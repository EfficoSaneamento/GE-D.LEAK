require('./registro')
global.CENARIO = {}
const { buscar } = require('C:/exb/client/your-extensions/widgets/shared-code/pc392.ts')
const linhas = Array.from({ length: 3589 }, (_, i) => ({ objectid: i + 1, x: i }))
const ds = (cap, maxInformado) => ({
  getSchema: () => ({ fields: { objectid: {}, x: {} } }),
  getLayerDefinition: () => ({ objectIdField: 'objectid', fields: [], ...(maxInformado ? { maxRecordCount: maxInformado } : {}) }),
  queryCount: async () => ({ count: linhas.length }),
  // como o serviço real: devolve no máximo "cap", mas o início da página usa o tamanho PEDIDO
  query: async ({ page, pageSize }) => ({ records: linhas.slice((page - 1) * pageSize, (page - 1) * pageSize + Math.min(cap, pageSize)).map(r => ({ getData: () => r })) })
})
;(async () => {
  for (const [cap, inf] of [[1000, 1000], [2000, 2000], [1000, undefined], [500, undefined], [1000, 2000]]) {
    const f = await buscar(ds(cap, inf), ['objectid', 'x'])
    const unicos = new Set(f.linhas.map(l => l.objectid)).size
    console.log(`${f.linhas.length === 3589 && unicos === 3589 ? 'OK  ' : 'ERRO'} limite real ${cap}, informado ${inf ?? '—'}: carregou ${f.linhas.length} (únicos ${unicos}) de 3589`)
  }
})()
