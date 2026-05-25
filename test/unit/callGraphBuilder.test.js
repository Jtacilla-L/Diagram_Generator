const path = require('path');
const { buildCallGraph } = require('../../src/analyzer/callGraphBuilder');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');
const ENTRY = path.join(FIXTURE, 'src', 'controllers', 'userController.js');

test('builds graph with controller → service → repository → model chain', () => {
  const { nodes, edges } = buildCallGraph(ENTRY, FIXTURE);
  const nodeIds = nodes.map(n => n.id);
  expect(nodeIds.some(id => id.includes('userController'))).toBe(true);
  expect(nodeIds.some(id => id.includes('userService'))).toBe(true);
  expect(nodeIds.some(id => id.includes('userRepository'))).toBe(true);
  expect(nodeIds.some(id => id.includes('User'))).toBe(true);
  expect(edges.length).toBeGreaterThan(0);
});

test('classifies nodes by type', () => {
  const { nodes } = buildCallGraph(ENTRY, FIXTURE);
  const ctrl = nodes.find(n => n.id.includes('userController'));
  const svc  = nodes.find(n => n.id.includes('userService'));
  const repo = nodes.find(n => n.id.includes('userRepository'));
  const model = nodes.find(n => n.id.includes('User') && n.id.includes('models'));
  expect(ctrl?.type).toBe('controller');
  expect(svc?.type).toBe('service');
  expect(repo?.type).toBe('repository');
  expect(model?.type).toBe('model');
});

test('no duplicate edges', () => {
  const { edges } = buildCallGraph(ENTRY, FIXTURE);
  const keys = edges.map(e => `${e.from}->${e.to}`);
  expect(new Set(keys).size).toBe(keys.length);
});
