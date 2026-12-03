// Carrega os widgets .ts/.tsx direto da fonte: compila com o TypeScript do ExB e troca jimu-* por simulações.
const Module = require('module')
const path = require('path')
const fs = require('fs')
const CLIENT = 'C:/exb/client'
const ts = require(path.join(CLIENT, 'node_modules/typescript'))
const SHARED = path.join(CLIENT, 'your-extensions/widgets/shared-code')
const MOCKS = path.join(__dirname, 'mocks')

const resolver = Module._resolveFilename
Module._resolveFilename = function (req, parent, ...rest) {
  if (req === 'jimu-core') return path.join(MOCKS, 'jimu-core.js')
  if (req === 'jimu-arcgis') return path.join(MOCKS, 'jimu-arcgis.js')
  if (req.startsWith('widgets/shared-code/')) req = path.join(SHARED, req.slice('widgets/shared-code/'.length))
  if (/^(react|react-dom|jsdom|scheduler)(\/|$)/.test(req)) return resolver.call(this, req, parent, false, { paths: [path.join(CLIENT, 'node_modules')] })
  for (const ext of ['', '.ts', '.tsx']) {
    const alvo = path.isAbsolute(req) ? req + ext : (parent && req.startsWith('.') ? path.resolve(path.dirname(parent.filename), req + ext) : null)
    if (alvo && fs.existsSync(alvo) && fs.statSync(alvo).isFile()) return alvo
  }
  return resolver.call(this, req, parent, ...rest)
}
const compilar = (m, file) => {
  const src = fs.readFileSync(file, 'utf8')
  const out = ts.transpileModule(src, { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } })
  m._compile(out.outputText, file)
}
require.extensions['.ts'] = compilar
require.extensions['.tsx'] = compilar
