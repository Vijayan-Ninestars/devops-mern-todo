/** Unit tests for middleware/validate.js (builds a fake req / res / next, no server). */
const { z } = require('zod');
const validate = require('../../src/middleware/validate');

const schema = z.object({
	body: z.object({ title: z.string().trim().min(1, 'Title is required') }),
	params: z.object({ id: z.coerce.number().int().positive() }),
});

const run = (req) => {
	const next = jest.fn();
	validate(schema)(req, {}, next);
	return next;
};

describe('middleware/validate.js', () => {
	describe('validate()', () => {
		test('calls next() with no error when the request is valid', () => {
			const next = run({ body: { title: 'ok' }, query: {}, params: { id: '1' } });
			expect(next).toHaveBeenCalledTimes(1);
			expect(next).toHaveBeenCalledWith();
		});

		test('replaces req.body and req.params with the cleaned values', () => {
			const req = { body: { title: '  spaced  ' }, query: {}, params: { id: '7' } };
			run(req);
			expect(req.body.title).toBe('spaced');
			expect(req.params.id).toBe(7);
		});

		test('passes a 400 "Validation failed" error to next() for invalid input', () => {
			const next = run({ body: { title: '' }, query: {}, params: { id: '1' } });
			const err = next.mock.calls[0][0];
			expect(err.statusCode).toBe(400);
			expect(err.message).toBe('Validation failed');
		});

		test('lists the errors by field name, for example { title: [...] }', () => {
			const next = run({ body: { title: '' }, query: {}, params: { id: '1' } });
			expect(next.mock.calls[0][0].details).toEqual({ title: ['Title is required'] });
		});

		test('reports errors from every part of the request', () => {
			const next = run({ body: { title: '' }, query: {}, params: { id: 'abc' } });
			expect(Object.keys(next.mock.calls[0][0].details).sort()).toEqual(['id', 'title']);
		});
	});
});
