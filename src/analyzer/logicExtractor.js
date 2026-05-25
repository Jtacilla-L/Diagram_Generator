const fs = require('fs');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const PARSE_OPTS = {
  sourceType: 'unambiguous',
  plugins: ['typescript', 'jsx', ['decorators', { decoratorsBeforeExport: true }], 'importMeta', 'dynamicImport'],
  errorRecovery: true,
};

function exprToText(node) {
  if (!node) return 'unknown';
  switch (node.type) {
    case 'Identifier':
      return node.name;
    case 'StringLiteral':
      return JSON.stringify(node.value);
    case 'NumericLiteral':
    case 'BooleanLiteral':
      return String(node.value);
    case 'NullLiteral':
      return 'null';
    case 'TemplateLiteral':
      return `\`${node.quasis.map(q => q.value.cooked).join('${...}')}\``;
    case 'ThisExpression':
      return 'this';
    case 'MemberExpression':
      return `${exprToText(node.object)}.${exprToText(node.property)}`;
    case 'CallExpression':
      return `${exprToText(node.callee)}(...)`;
    case 'AwaitExpression':
      return `await ${exprToText(node.argument)}`;
    case 'BinaryExpression':
    case 'LogicalExpression':
      return `${exprToText(node.left)} ${node.operator} ${exprToText(node.right)}`;
    case 'UnaryExpression':
      return `${node.operator}${exprToText(node.argument)}`;
    case 'ConditionalExpression':
      return `${exprToText(node.test)} ? ${exprToText(node.consequent)} : ${exprToText(node.alternate)}`;
    case 'ObjectExpression':
      return '{...}';
    case 'ArrayExpression':
      return '[...]';
    default:
      return node.type;
  }
}

function findFunctions(ast) {
  const functions = new Map();

  traverse(ast, {
    FunctionDeclaration(nodePath) {
      const name = nodePath.node.id?.name;
      if (name) functions.set(name, nodePath.node);
    },
    VariableDeclarator(nodePath) {
      const id = nodePath.node.id;
      const init = nodePath.node.init;
      if (!id || id.type !== 'Identifier') return;
      if (!init) return;
      if (init.type === 'FunctionExpression' || init.type === 'ArrowFunctionExpression') {
        functions.set(id.name, init);
      }
    },
    ClassMethod(nodePath) {
      const key = nodePath.node.key;
      if (key?.type === 'Identifier') {
        functions.set(key.name, nodePath.node);
      }
    },
  });

  return functions;
}

function asStatements(fnNode) {
  if (!fnNode) return [];
  if (fnNode.body?.type === 'BlockStatement') return fnNode.body.body || [];
  if (fnNode.type === 'ArrowFunctionExpression' && fnNode.body) {
    return [{ type: 'ReturnStatement', argument: fnNode.body }];
  }
  return [];
}

function sanitizeNodeText(text) {
  return String(text || '')
    .replace(/"/g, '\\"')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toStatements(node) {
  if (!node) return [];
  if (node.type === 'BlockStatement') return node.body || [];
  return [node];
}

function isDbCall(text) {
  return /\b(db|repository|repo|model|find|save|create|update|delete|insert|upsert)\b/i.test(text);
}

function callToLabel(callNode, fromAwait = false) {
  const calleeText = exprToText(callNode.callee);
  const compact = calleeText.replace(/\.\.\./g, '');

  if (/Promise\.allSettled/i.test(compact)) return { text: 'Promise.allSettled', kind: 'parallel' };
  if (/Promise\.all/i.test(compact)) return { text: 'Promise.all', kind: 'parallel' };

  const maybeDb = isDbCall(compact);
  const prefix = fromAwait ? 'await ' : '';
  const text = `${prefix}${compact}`;
  return { text, kind: maybeDb ? 'db' : 'action' };
}

function createBuilder(maxSteps = 180) {
  return {
    maxSteps,
    stepCount: 0,
    nodeSeq: 0,
    nodes: [],
    edges: [],
  };
}

function addNode(ctx, kind, text) {
  if (ctx.stepCount >= ctx.maxSteps) return null;
  ctx.stepCount += 1;
  ctx.nodeSeq += 1;
  const id = `N${ctx.nodeSeq}`;
  ctx.nodes.push({ id, kind, text: sanitizeNodeText(text).slice(0, 140) });
  return id;
}

function addEdges(ctx, fromIds, toId, label) {
  if (!toId) return;
  for (const from of fromIds) {
    if (!from) continue;
    ctx.edges.push({ from, to: toId, label: label || null });
  }
}

function branchLabel(label) {
  if (!label) return null;
  const t = String(label).toLowerCase();
  if (t === 'yes') return 'si';
  if (t === 'no') return 'no';
  return label;
}

function processStatements(statements, incoming, ctx, entryLabel = null) {
  let currentIncoming = incoming;
  let firstEdgeLabel = entryLabel;

  for (const stmt of statements || []) {
    const result = processStatement(stmt, currentIncoming, ctx, firstEdgeLabel);
    firstEdgeLabel = null;
    currentIncoming = result.next;
    if (currentIncoming.length === 0) break;
  }

  return currentIncoming;
}

function processStatement(stmt, incoming, ctx, edgeLabel = null) {
  if (!stmt || ctx.stepCount >= ctx.maxSteps) return { next: incoming };

  switch (stmt.type) {
    case 'ExpressionStatement': {
      const expr = stmt.expression;
      if (expr?.type === 'AwaitExpression' && expr.argument?.type === 'CallExpression') {
        const info = callToLabel(expr.argument, true);
        const nodeId = addNode(ctx, info.kind, info.text);
        addEdges(ctx, incoming, nodeId, edgeLabel);
        return { next: nodeId ? [nodeId] : incoming };
      }
      if (expr?.type === 'CallExpression') {
        const info = callToLabel(expr);
        const nodeId = addNode(ctx, info.kind, info.text);
        addEdges(ctx, incoming, nodeId, edgeLabel);
        return { next: nodeId ? [nodeId] : incoming };
      }
      return { next: incoming };
    }

    case 'VariableDeclaration': {
      let current = incoming;
      let first = edgeLabel;
      for (const decl of stmt.declarations || []) {
        const varName = decl.id?.type === 'Identifier' ? decl.id.name : 'value';
        if (decl.init?.type === 'AwaitExpression' && decl.init.argument?.type === 'CallExpression') {
          const info = callToLabel(decl.init.argument, true);
          const nodeId = addNode(ctx, info.kind, `set ${varName} = ${info.text}`);
          addEdges(ctx, current, nodeId, first);
          current = nodeId ? [nodeId] : current;
          first = null;
        } else if (decl.init?.type === 'CallExpression') {
          const info = callToLabel(decl.init);
          const nodeId = addNode(ctx, info.kind, `set ${varName} = ${info.text}`);
          addEdges(ctx, current, nodeId, first);
          current = nodeId ? [nodeId] : current;
          first = null;
        }
      }
      return { next: current };
    }

    case 'IfStatement': {
      const decisionId = addNode(ctx, 'decision', `if ${exprToText(stmt.test)}`);
      addEdges(ctx, incoming, decisionId, edgeLabel);

      const thenExits = processStatements(toStatements(stmt.consequent), decisionId ? [decisionId] : incoming, ctx, 'si');
      const elseStmts = stmt.alternate ? toStatements(stmt.alternate) : [];
      const elseExits = elseStmts.length > 0
        ? processStatements(elseStmts, decisionId ? [decisionId] : incoming, ctx, 'no')
        : (decisionId ? [decisionId] : incoming);

      return { next: [...thenExits, ...elseExits] };
    }

    case 'SwitchStatement': {
      const decisionId = addNode(ctx, 'decision', `switch ${exprToText(stmt.discriminant)}`);
      addEdges(ctx, incoming, decisionId, edgeLabel);
      const exits = [];
      for (const c of stmt.cases || []) {
        const label = c.test ? `case ${exprToText(c.test)}` : 'default';
        const caseExits = processStatements(c.consequent || [], decisionId ? [decisionId] : incoming, ctx, label);
        exits.push(...caseExits);
      }
      return { next: exits.length > 0 ? exits : (decisionId ? [decisionId] : incoming) };
    }

    case 'TryStatement': {
      const tryNode = addNode(ctx, 'action', 'try');
      addEdges(ctx, incoming, tryNode, edgeLabel);
      const baseIncoming = tryNode ? [tryNode] : incoming;

      const tryExits = processStatements(stmt.block?.body || [], baseIncoming, ctx);
      let exits = [...tryExits];

      if (stmt.handler) {
        const catchLabel = `catch ${stmt.handler.param ? exprToText(stmt.handler.param) : 'error'}`;
        const catchExits = processStatements(stmt.handler.body?.body || [], baseIncoming, ctx, catchLabel);
        exits = [...exits, ...catchExits];
      }

      if (stmt.finalizer) {
        const finExits = processStatements(stmt.finalizer.body || [], exits, ctx, 'finally');
        exits = finExits;
      }

      return { next: exits };
    }

    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'WhileStatement':
    case 'DoWhileStatement': {
      const condition = stmt.type === 'WhileStatement' || stmt.type === 'DoWhileStatement'
        ? exprToText(stmt.test)
        : stmt.type;
      const loopNode = addNode(ctx, 'decision', `loop ${condition}`);
      addEdges(ctx, incoming, loopNode, edgeLabel);
      const loopIncoming = loopNode ? [loopNode] : incoming;
      const bodyExits = processStatements(toStatements(stmt.body), loopIncoming, ctx, 'iterar');
      for (const ex of bodyExits) {
        if (loopNode) ctx.edges.push({ from: ex, to: loopNode, label: 'next' });
      }
      return { next: loopIncoming };
    }

    case 'ReturnStatement': {
      const text = `return ${stmt.argument ? exprToText(stmt.argument) : ''}`.trim();
      const terminal = addNode(ctx, 'terminal', text);
      addEdges(ctx, incoming, terminal, edgeLabel);
      return { next: [] };
    }

    case 'ThrowStatement': {
      const terminal = addNode(ctx, 'terminal', `throw ${exprToText(stmt.argument)}`);
      addEdges(ctx, incoming, terminal, edgeLabel);
      return { next: [] };
    }

    default:
      return { next: incoming };
  }
}

function pickHandlerFunction(functions, handlerName) {
  if (handlerName && functions.has(handlerName)) return { name: handlerName, node: functions.get(handlerName) };
  const first = [...functions.entries()][0];
  if (!first) return null;
  return { name: first[0], node: first[1] };
}

function buildInternalFlowMermaid(endpoint, handlerName, graphNodes, graphEdges, exits) {
  const lines = ['flowchart LR'];
  const safeEndpoint = sanitizeNodeText(endpoint);
  const safeHandler = sanitizeNodeText(handlerName || 'handler');
  lines.push(`  START([${safeEndpoint}])`);

  for (const node of graphNodes) {
    if (node.kind === 'decision') {
      lines.push(`  ${node.id}{${node.text}}`);
    } else if (node.kind === 'terminal') {
      lines.push(`  ${node.id}([${node.text}])`);
    } else if (node.kind === 'db') {
      lines.push(`  ${node.id}[(${node.text})]`);
    } else if (node.kind === 'parallel') {
      lines.push(`  ${node.id}[/${node.text}/]`);
    } else {
      lines.push(`  ${node.id}[${node.text}]`);
    }
  }

  for (const edge of graphEdges) {
    const label = branchLabel(edge.label);
    if (label) lines.push(`  ${edge.from} -- ${label} --> ${edge.to}`);
    else lines.push(`  ${edge.from} --> ${edge.to}`);
  }

  lines.push(`  END([End ${safeHandler}])`);
  for (const ex of exits) {
    lines.push(`  ${ex} --> END`);
  }

  return lines.join('\n');
}

/**
 * Extracts internal handler logic from the endpoint entry file.
 * @param {string} entryFile
 * @param {string|null} handlerName
 * @param {string} endpoint
 * @returns {{ handlerName: string|null, logicSteps: {type:string,text:string}[], internalFlowMermaid: string|null }}
 */
function extractInternalLogic(entryFile, handlerName, endpoint) {
  let code;
  try {
    code = fs.readFileSync(entryFile, 'utf8');
  } catch {
    return { handlerName: handlerName || null, logicSteps: [], internalFlowMermaid: null };
  }

  let ast;
  try {
    ast = parser.parse(code, PARSE_OPTS);
  } catch {
    return { handlerName: handlerName || null, logicSteps: [], internalFlowMermaid: null };
  }

  const functions = findFunctions(ast);
  const picked = pickHandlerFunction(functions, handlerName);
  if (!picked) {
    return { handlerName: handlerName || null, logicSteps: [], internalFlowMermaid: null };
  }

  const ctx = createBuilder(220);
  const exits = processStatements(asStatements(picked.node), ['START'], ctx);
  const finalExits = exits.length > 0 ? exits : ['START'];

  const logicSteps = ctx.nodes.map(n => ({ type: n.kind === 'terminal' ? 'terminal' : n.kind === 'decision' ? 'decision' : 'action', text: n.text }));

  const internalFlowMermaid = ctx.nodes.length > 0
    ? buildInternalFlowMermaid(endpoint || `Endpoint ${handlerName || picked.name}`, picked.name, ctx.nodes, ctx.edges, finalExits)
    : null;

  return {
    handlerName: picked.name,
    logicSteps,
    internalFlowMermaid,
  };
}

module.exports = { extractInternalLogic };