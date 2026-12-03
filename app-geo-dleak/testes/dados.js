// Dados simulados (parecidos com os reais) + fontes de dados falsas + fetch falso do ArcGIS REST.
// global.CENARIO = { camposOS: bool, programacao: bool }
const BASE = 'https://services6.arcgis.com/ORG/arcgis/rest/services'
const SVC = `${BASE}/service_54092af3defc462aa66799c7dd2fb04b_form/FeatureServer`
const PROG_SVC = `${BASE}/PROGRAMACAO_PC392/FeatureServer`
const VEIC_SVC = `${BASE}/VEICULOS_CONTELE_PC392/FeatureServer`
const IDS = {
  OC: 'dataSource_2-19905731c2e-layer-12-19905731fb9-layer-13',
  REL: 'dataSource_2-19905731c2e-layer-12-19905731fba-layer-15',
  EXT: 'dataSource_2-19905731c2e-layer-12-19905731fba-layer-14',
  DEN: 'dataSource_2-19905731c2e-layer-12-1990576ee02-layer-16'
}
let semente = 42
const rnd = () => { semente = (semente * 16807) % 2147483647; return (semente - 1) / 2147483646 }
const pick = a => a[Math.floor(rnd() * a.length)]
const DIA = 86400000
const agora = Date.now()
const LIDERES = ['Técnico Alfa', 'Técnico Bravo', 'Técnico Charlie', 'Técnico Delta']
const SUBS = ['PIRITUBA', 'FREGUESIA DO Ó', 'BRASILANDIA', 'JARAGUA']
const PLANTAS = ['3311', '3312', '3411', '3412', '3511']
const RUAS = ['RUA A', 'RUA DAS FLORES', 'AV. ITABERABA', 'RUA PARAPUA', "RUA D'ÁVILA"]

function gerar () {
  semente = 42
  const oc = []; const rel = []; const ext = []
  for (let i = 1; i <= 420; i++) {
    const data = agora - Math.floor(rnd() * 420) * DIA - Math.floor(rnd() * 20) * 3600000
    const conf = rnd() < 0.55 ? 'sim' : (rnd() < 0.5 ? 'nao' : null)
    const r = {
      objectid: i, data_rel_v: data, endereco_vaz: pick(RUAS), Num_imovel_vaz: String(Math.floor(rnd() * 900)), tipo_vaz: pick(['UVV', 'VV']), Local_vaz: pick(['rede', 'ramal', 'ramal', 'registro', 'cavalete']), planta_v: pick(PLANTAS), lider_tecnico_v: pick(LIDERES), obs_confimacao: null, medicao_vaz: rnd() < 0.8 ? 50 + Math.floor(rnd() * 450) : null,
      vaz_confirmado: conf, vaz_repaarado: conf === 'sim' && rnd() < 0.6 ? 'sim' : null, subsetor_abastecimento_v: pick(SUBS)
    }
    if (global.CENARIO.camposOS) {
      const temOS = rnd() < 0.6
      r.num_os = temOS ? String(100000 + i) : null; r.data_os = temOS ? data + 2 * DIA : null
      r.status_os = temOS ? (rnd() < 0.08 ? 'devolvida' : 'aberta') : null; r.motivo_devolucao = r.status_os === 'devolvida' ? 'Endereço errado' : null
      r.regional = pick(['NORTE', 'LESTE'])
    }
    r.EditDate = r.vaz_repaarado === 'sim' ? r.data_rel_v + 3 * DIA : r.data_rel_v
    oc.push(r)
  }
  for (let d = 0; d < 400; d++) {
    for (const l of LIDERES) {
      if (rnd() < 0.35) continue
      const data = agora - d * DIA - 5 * 3600000
      rel.push({ objectid: rel.length + 1, data_relatorio: data, lider_tecnico: l, equipe_1: 'Carlos Souza, Bruno Alves', equipe_2: null, subsetor_abastecimento: rnd() < 0.15 ? 'SANTANA' : pick(SUBS), ligacao_total: Math.floor(rnd() * 80), extensao_total: rnd() * 8 })
      ext.push({ objectid: ext.length + 1, data_rel_r: data, lider_tecnico_r: l, subsetor_abastecimento_r: pick(SUBS), km_percorrido: +(rnd() * 9).toFixed(2) })
    }
  }
  return { oc, rel, ext, prog: [] }
}

const campo = (name, type, extra = {}) => ({ name, type, alias: name, ...extra })
const dom = (vals) => ({ type: 'codedValue', name: 'd', codedValues: vals.map(([code, name]) => ({ code, name })) })
function defs () {
  const ocF = [campo('objectid', 'esriFieldTypeOID'), campo('data_rel_v', 'esriFieldTypeDate'), campo('endereco_vaz', 'esriFieldTypeString'), campo('Num_imovel_vaz', 'esriFieldTypeString'),
    campo('tipo_vaz', 'esriFieldTypeString'), campo('Local_vaz', 'esriFieldTypeString', { domain: dom([['rede', 'Rede'], ['ramal', 'Ramal'], ['registro', 'Registro'], ['cavalete', 'Cavalete']]) }), campo('planta_v', 'esriFieldTypeString'), campo('lider_tecnico_v', 'esriFieldTypeString'), campo('obs_confimacao', 'esriFieldTypeString'), campo('medicao_vaz', 'esriFieldTypeInteger'), campo('EditDate', 'esriFieldTypeDate'),
    campo('vaz_confirmado', 'esriFieldTypeString', { domain: dom([['sim', 'Sim'], ['nao', 'Não']]) }), campo('vaz_repaarado', 'esriFieldTypeString', { domain: dom([['sim', 'Sim'], ['nao', 'Não']]) }),
    campo('subsetor_abastecimento_v', 'esriFieldTypeString'), campo('Local_vaz', 'esriFieldTypeString')]
  if (global.CENARIO.camposOS) ocF.push(campo('num_os', 'esriFieldTypeString'), campo('data_os', 'esriFieldTypeDate'), campo('status_os', 'esriFieldTypeString'), campo('motivo_devolucao', 'esriFieldTypeString'), campo('regional', 'esriFieldTypeString'))
  return {
    2: { name: 'OCORRÊNCIAS', objectIdField: 'objectid', geometryType: 'esriGeometryPoint', fields: ocF },
    0: { name: 'RELATÓRIOS', objectIdField: 'objectid', fields: [campo('objectid', 'esriFieldTypeOID'), campo('data_relatorio', 'esriFieldTypeDate'), campo('lider_tecnico', 'esriFieldTypeString'), campo('subsetor_abastecimento', 'esriFieldTypeString'), campo('equipe_1', 'esriFieldTypeString'), campo('equipe_2', 'esriFieldTypeString'), campo('ligacao_total', 'esriFieldTypeInteger'), campo('extensao_total', 'esriFieldTypeDouble')] },
    1: { name: 'EXTENSÃO', objectIdField: 'objectid', fields: [campo('objectid', 'esriFieldTypeOID'), campo('data_rel_r', 'esriFieldTypeDate'), campo('lider_tecnico_r', 'esriFieldTypeString'), campo('subsetor_abastecimento_r', 'esriFieldTypeString'), campo('km_percorrido', 'esriFieldTypeDouble')] },
    prog: { name: 'PROGRAMACAO', objectIdField: 'OBJECTID', geometryType: 'esriGeometryPolygon', fields: ['OBJECTID', 'data_prog', 'equipe', 'subsetor', 'turno', 'tipo_servico', 'meta_km', 'integrantes', 'observacao', 'status_prog'].map(n => campo(n, n === 'OBJECTID' ? 'esriFieldTypeOID' : n === 'data_prog' ? 'esriFieldTypeDate' : n === 'meta_km' ? 'esriFieldTypeDouble' : 'esriFieldTypeString')) }
  }
}

// ---------- WHERE simplificado (o suficiente para as consultas dos widgets) ----------
const ts = s => { const m = /(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s); return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) }
function filtro (where, campos) {
  const w = String(where || '1=1')
  const usados = (w.match(/\b[a-z_][a-z0-9_]*\b/gi) || []).filter(x => /_/.test(x) || ['objectid', 'OBJECTID', 'regional', 'equipe', 'subsetor', 'turno'].includes(x))
  const faltando = usados.filter(x => !campos.includes(x) && !/^(timestamp|null|is|and|or|not|like|upper|between|in|current_timestamp|interval|day)$/i.test(x))
  if (faltando.length) { const e = new Error(`Invalid field: ${faltando[0]}`); e.campo = faltando[0]; throw e }
  const conds = []
  let m
  const re1 = /(\w+)\s+BETWEEN\s+timestamp\s+'([^']+)'\s+AND\s+timestamp\s+'([^']+)'/gi
  while ((m = re1.exec(w))) { const [c, a, b] = [m[1], ts(m[2]), ts(m[3])]; conds.push(r => r[c] >= a && r[c] <= b) }
  const re2 = /(\w+)\s*(>=|<)\s*timestamp\s+'([^']+)'/gi
  while ((m = re2.exec(w))) { const [c, op, v] = [m[1], m[2], ts(m[3])]; conds.push(r => op === '>=' ? r[c] >= v : r[c] < v) }
  const re3 = /\b(\w+)\s*=\s*(\d+)\b/g
  while ((m = re3.exec(w))) { if (m[1] === '1') continue; const [c, v] = [m[1], +m[2]]; conds.push(r => Number(r[c]) === v) }
  const re4 = /\b(\w+)\s*=\s*'([^']*)'/g
  while ((m = re4.exec(w))) { const [c, v] = [m[1], m[2]]; conds.push(r => String(r[c] ?? '') === v) }
  const reIn = /\b(\w+)\s+IN\s*\(([^)]*)\)/gi
  while ((m = reIn.exec(w))) { const c = m[1]; const vs = m[2].split(',').map(s => s.trim().replace(/^'|'$/g, '')); conds.push(r => vs.includes(String(r[c] ?? ''))) }
  const reNN = /\b(\w+)\s+IS\s+NOT\s+NULL\s+AND\s+\1\s*<>\s*''/gi
  while ((m = reNN.exec(w))) { const c = m[1]; conds.push(r => r[c] !== null && r[c] !== undefined && r[c] !== '') }
  const re5 = /UPPER\((\w+)\)\s+LIKE\s+'%([^%']*)%'/gi
  const likes = []
  while ((m = re5.exec(w))) { const [c, v] = [m[1], m[2]]; likes.push(r => String(r[c] ?? '').toUpperCase().includes(v)) }
  return r => conds.every(f => f(r)) && (!likes.length || likes.some(f => f(r)))
}
const VIEWS = {
  dataView_1: r => r.vaz_confirmado === 'sim',
  dataView_2: r => { if (!('num_os' in r)) throw new Error('Invalid field: num_os'); return !!r.num_os && r.status_os !== 'devolvida' && (r.vaz_confirmado == null || (r.vaz_confirmado === 'sim' && r.vaz_repaarado !== 'sim')) },
  dataView_3: r => { if (!('num_os' in r)) throw new Error('Invalid field: num_os'); return !r.num_os || r.status_os === 'devolvida' },
  dataView_4: r => { if (!('num_os' in r)) throw new Error('Invalid field: num_os'); return !!r.num_os && r.status_os !== 'devolvida' },
  dataView_5: r => { if (!('status_os' in r)) throw new Error('Invalid field: status_os'); return r.status_os === 'devolvida' }
}

let D = null; let DEF = null
const log = { updateQueryParams: [], applyEdits: [], fetch: [] }
const fontes = new Map()
function reset () { D = gerar(); DEF = defs(); fontes.clear(); log.updateQueryParams.length = 0; log.applyEdits.length = 0; log.fetch.length = 0 }

function fonte (id) {
  if (fontes.has(id)) return fontes.get(id)
  const [base, view] = id.split(/-(?=dataView_)/)
  let linhas; let def; let url
  if (base === IDS.OC || base === IDS.DEN) { linhas = () => D.oc; def = DEF[2]; url = `${SVC}/2` } else if (base === IDS.REL) { linhas = () => D.rel; def = DEF[0]; url = `${SVC}/0` } else if (base === IDS.EXT) { linhas = () => D.ext; def = DEF[1]; url = `${SVC}/1` } else return null
  const campos = def.fields.map(f => f.name)
  const ds = {
    id, url, _ouvintes: [], _where: '1=1', _sel: [],
    getSchema: () => ({ fields: Object.fromEntries(campos.map(c => [c, { name: c }])) }),
    getLayerDefinition: () => def,
    getCurrentQueryParams: () => ({ where: ds._where }),
    getMainDataSource: () => (view ? fonte(base) : ds),
    getRootDataSource: () => ({ itemId: '699d64937a184cf89462f290d1a8e6c7' }),
    _filtrar (where) {
      const v = view ? VIEWS[view] : () => true
      const f1 = filtro(ds._where, campos); const f2 = filtro(where, campos)
      return linhas().filter(r => v(r) && f1(r) && f2(r))
    },
    async query (q = {}) { const l = ds._filtrar(q.where); const ps = q.pageSize || 1000; const pg = q.page || 1; return { records: l.slice((pg - 1) * ps, pg * ps).map(r => ({ getData: () => r })) } },
    async queryCount (q = {}) { return { count: ds._filtrar(q.where).length } },
    async queryById (oid) { const r = linhas().find(x => x.objectid === Number(oid)); return r ? { getData: () => r } : null },
    updateQueryParams (q, wid) { ds._where = q?.where || '1=1'; log.updateQueryParams.push({ id, where: ds._where, wid }); ds._ouvintes.forEach(o => o.onQueryRequired?.()) },
    getSelectedRecordIds: () => ds._sel,
    selectRecordsByIds (ids) { ds._sel = ids; ds._ouvintes.forEach(o => o.onSelectionChange?.()) },
    clearSelection () { ds._sel = [] }
  }
  fontes.set(id, ds); return ds
}

// ---------- fetch falso (ArcGIS REST + portal) ----------
async function fetchFalso (url, opts = {}) {
  const p = Object.fromEntries(new URLSearchParams(opts.body || ''))
  log.fetch.push({ url, p })
  const ok = obj => ({ ok: true, status: 200, json: async () => obj })
  const erro = msg => ok({ error: { code: 400, message: msg } })
  const camada = (u) => {
    if (u.startsWith(PROG_SVC)) return global.CENARIO.programacao ? { def: DEF.prog, linhas: D.prog } : null
    const m = /FeatureServer\/(\d+)/.exec(u); if (!m || !u.startsWith(SVC)) return null
    return { def: DEF[m[1]], linhas: m[1] === '2' ? D.oc : m[1] === '0' ? D.rel : D.ext }
  }
  // veículos (camadas do Notebook Contele): 3 carros — ligado, desligado e sem comunicação (posição de 5 h atrás)
  if (url.startsWith(VEIC_SVC)) {
    const agoraV = Date.now()
    const carros = [
      { OBJECTID: 1, veiculo_id: 'v1', veiculo: 'TJO6E54 - PC 392', placa: 'TJO6E54', modelo: 'Strada', motorista: 'Técnico Alfa', situacao: 'ligado', velocidade: 32, latitude: -23.47, longitude: -46.7, posicao_em: agoraV - 5 * 60000, sincronizado_em: agoraV - 4 * 60000 },
      { OBJECTID: 2, veiculo_id: 'v2', veiculo: 'TXB9E39 - PC 392', placa: 'TXB9E39', modelo: 'Saveiro', motorista: '', situacao: 'desligado', velocidade: 0, latitude: -23.48, longitude: -46.71, posicao_em: agoraV - 30 * 60000, sincronizado_em: agoraV - 4 * 60000 },
      { OBJECTID: 3, veiculo_id: 'v3', veiculo: 'SVW0F56 - PC 392', placa: 'SVW0F56', modelo: 'Strada', motorista: 'Técnico Delta', situacao: 'ligado', velocidade: 10, latitude: -23.49, longitude: -46.72, posicao_em: agoraV - 5 * 3600000, sincronizado_em: agoraV - 4 * 60000 }
    ]
    if (/FeatureServer\/0$/.test(url)) return ok({ fields: Object.keys(carros[0]).map(n => ({ name: n })) })
    if (/FeatureServer\/0\/query$/.test(url)) return ok({ features: carros.map((c, i) => ({ attributes: c, geometry: { x: -5180000 + i * 500, y: -2710000 + i * 500 } })) })
    if (/FeatureServer\/1\/query$/.test(url)) {
      const id = (/veiculo_id = '([^']+)'/.exec(p.where || '') || [])[1]
      log.trajeto = p.where
      return ok({ features: id === 'v1' ? [0, 1, 2, 3].map(k => ({ attributes: { posicao_em: agoraV - (4 - k) * 900000, velocidade: 20 }, geometry: { x: -5181000 + k * 300, y: -2711000 + k * 200 } })) : [] })
    }
    return erro('rota de veículos não simulada')
  }
  if (/\/sharing\/rest\/search$/.test(url)) return ok({ results: [] })
  if (/isServiceNameAvailable/.test(url)) return ok({ available: !global.CENARIO.programacao })
  if (/\/query$/.test(url)) {
    const c = camada(url); if (!c) return erro('Service not found')
    let l
    try { l = c.linhas.filter(filtro(p.where, c.def.fields.map(f => f.name))) } catch (e) { return erro(e.message) }
    if (p.returnCountOnly === 'true') return ok({ count: l.length })
    const out = (p.outFields || '*') === '*' ? c.def.fields.map(f => f.name) : p.outFields.split(',')
    const falta = out.find(o => !c.def.fields.some(f => f.name === o)); if (falta) return erro(`Invalid field: ${falta}`)
    if (p.orderByFields) { const [f, dir] = p.orderByFields.split(' '); l = [...l].sort((a, b) => (a[f] > b[f] ? 1 : -1) * (dir === 'DESC' ? -1 : 1)) }
    if (p.returnDistinctValues === 'true') { const vs = [...new Set(l.map(r => r[out[0]]))]; return ok({ features: vs.map(v => ({ attributes: { [out[0]]: v } })) }) }
    const off = +(p.resultOffset || 0); const n = +(p.resultRecordCount || 2000)
    return ok({ features: l.slice(off, off + n).map(r => ({ attributes: Object.fromEntries(out.map(o => [o, r[o] ?? null])), geometry: p.returnGeometry === 'true' ? (r.__geom || { x: -5180000, y: -2710000 }) : undefined })) })
  }
  if (/\/applyEdits$/.test(url)) {
    log.applyEdits.push({ url, p })
    const c = camada(url)
    const adds = JSON.parse(p.adds || '[]'); const ups = JSON.parse(p.updates || '[]')
    if (c && url.startsWith(PROG_SVC)) adds.forEach(a => c.linhas.push({ OBJECTID: c.linhas.length + 1, ...a.attributes, __geom: a.geometry }))
    return ok({ addResults: adds.map((_, i) => ({ success: true, objectId: i + 1 })), updateResults: ups.map(() => ({ success: true })), deleteResults: (p.deletes ? p.deletes.split(',') : []).map(() => ({ success: true })) })
  }
  if (/FeatureServer\/\d+$/.test(url)) { const c = camada(url); return c ? ok(c.def) : erro('Service not found') }
  if (/FeatureServer$/.test(url)) return url.startsWith(PROG_SVC) && !global.CENARIO.programacao ? erro('Service not found') : ok({ layers: [{ id: 0 }], serviceItemId: 'abc' })
  return erro('rota não simulada: ' + url)
}

module.exports = { IDS, SVC, PROG_SVC, VEIC_SVC, reset, fonte, fetchFalso, log, dados: () => D }
