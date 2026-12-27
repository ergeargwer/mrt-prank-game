// Minimal node:fs typing for asset-existence checks in tests
// (project has no @types/node; vitest runs these in Node).
declare module 'node:fs' {
  export function existsSync(path: string): boolean;
}
