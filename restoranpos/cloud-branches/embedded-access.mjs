import ts from 'typescript';

// Embedded renderers receive session and access checks from their host.
export function patchEmbeddedAccess(source, required = false) {
  const ast = ts.createSourceFile('embedded.js', source, ts.ScriptTarget.Latest, true);
  const boundary = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'PsSubscriptionBoundary');
  if (!boundary) {
    if (required) throw new Error('Desktop subscription boundary missing in embedded renderer');
    return source;
  }
  return source.slice(0, boundary.getStart(ast)) +
    'function PsSubscriptionBoundary({children}){return children;}' + source.slice(boundary.end);
}
