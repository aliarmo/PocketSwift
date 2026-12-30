// Older running servers key the compiler cache solely by submitted source.
// Version only the temporary compiler input. ZIP exports always use the editor text.
export const compilerInput = (source) => source + '\n// PocketSwift scene ABI 20\n'
