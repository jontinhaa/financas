// Só o pedaço de `process` que os testes usam, sem puxar @types/node.
declare const process: { env: Record<string, string | undefined> }
