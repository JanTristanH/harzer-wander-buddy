// maplibre-gl 6 ships ESM only. Two adjustments let Metro bundle it for the web:
// - `import.meta` is a syntax error in the classic scripts Metro emits.
// - Its worker imports user-provided scripts by URL at runtime. Metro rejects
//   such calls unless they are marked as not bundled.
function ignoreRuntimeImports({ types: t }) {
  return {
    visitor: {
      CallExpression({ node }, { filename }) {
        if (!filename?.endsWith('maplibre-gl-worker.mjs')) return;
        if (t.isImport(node.callee) && !t.isStringLiteral(node.arguments[0])) {
          t.addComment(node.arguments[0], 'leading', ' @metro-ignore ');
        }
      },
    },
  };
}

module.exports = (api) => {
  api.cache(true);
  return {
    // npm may nest babel-preset-expo below expo, so go through expo itself.
    presets: [['expo/internal/babel-preset', { web: { unstable_transformImportMeta: true } }]],
    // No `overrides.test`: Expo's Metro cache key loads this config without a filename.
    plugins: [ignoreRuntimeImports],
  };
};
