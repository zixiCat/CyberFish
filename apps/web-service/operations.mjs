import { Type } from '@sinclair/typebox';
export { catalog, run } from './web-operations.mjs';

export const runSchema = Type.Object({
  text: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
}, { additionalProperties: false });
