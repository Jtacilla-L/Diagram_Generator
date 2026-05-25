const { routeParser } = require('../../src/analyzer/routeParser');

test('detects router.get and router.post', () => {
  const code = `
    const router = require('express').Router();
    router.get('/api/users/:id', getUser);
    router.post('/api/users', createUser);
  `;
  const routes = routeParser(code);
  expect(routes).toContainEqual({ method: 'GET', path: '/api/users/:id', handlerName: 'getUser' });
  expect(routes).toContainEqual({ method: 'POST', path: '/api/users', handlerName: 'createUser' });
});

test('detects app.put and app.delete', () => {
  const code = `
    app.put('/items/:id', updateItem);
    app.delete('/items/:id', deleteItem);
  `;
  const routes = routeParser(code);
  expect(routes).toContainEqual({ method: 'PUT', path: '/items/:id', handlerName: 'updateItem' });
  expect(routes).toContainEqual({ method: 'DELETE', path: '/items/:id', handlerName: 'deleteItem' });
});

test('detects NestJS decorators @Get and @Post', () => {
  const code = `
    class UserController {
      @Get('/users/:id')
      getUser() {}
      @Post('/users')
      createUser() {}
    }
  `;
  const routes = routeParser(code);
  expect(routes).toContainEqual({ method: 'GET', path: '/users/:id', handlerName: null });
  expect(routes).toContainEqual({ method: 'POST', path: '/users', handlerName: null });
});

test('returns [] for file with no routes', () => {
  const code = `const x = 1; function foo() { return x; }`;
  expect(routeParser(code)).toEqual([]);
});

test('deduplicates identical routes', () => {
  const code = `
    router.get('/api/users', listUsers);
    router.get('/api/users', listUsers);
  `;
  const routes = routeParser(code);
  const matches = routes.filter(r => r.method === 'GET' && r.path === '/api/users');
  expect(matches).toHaveLength(1);
});

test('returns [] for unparseable code', () => {
  expect(routeParser('this is not valid javascript !!!')).toEqual([]);
});
