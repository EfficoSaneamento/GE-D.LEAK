// Cálculos da visão gerencial (tudo no navegador, a partir das linhas já filtradas pelo filtro do cabeçalho)

export type Linha = { [campo: string]: any }
export type Dominios = { [campo: string]: { [code: string]: string } }

export interface Fonte { linhas: Linha[], campos: string[], dominios: Dominios }

export interface Mes { mes: string, rotulo: string, apontados: number, confirmados: number, naoConfirmados: number, reparados: number, comOS: number, km: number, relatorios: number, dias: number, porTipo: { [tipo: string]: number } }

/** Detalhe por setor (subsetor de abastecimento) */
export interface Setor { nome: string, apontados: number, confirmados: number, naoConfirmados: number, reparados: number, aguardando: number, porSit: { [k in Sit]?: number }, porTipo: Array<{ nome: string, valor: number }>, ruas: number, plantas: number, ultimo: number | null }

/** Indicadores de um mês (mesmas fórmulas dos cards do topo) */
export function kpisDoMes (m: Mes) {
  return {
    taxaConf: m.apontados ? m.confirmados / m.apontados : null,
    vazKm: m.km ? m.apontados / m.km : null,
    relDia: m.dias ? m.relatorios / m.dias : null,
    taxaRep: m.confirmados ? m.reparados / m.confirmados : null
  }
}

/** Situação de cada vazamento (mesma regra do mapa e das etiquetas). Sem os campos de OS, "Sem OS" vira "Em análise". */
export type Sit = 'devolvido' | 'reparado' | 'confirmado' | 'naoConfirmado' | 'osAberta' | 'semOS'
export const ORDEM_SIT: Sit[] = ['semOS', 'osAberta', 'confirmado', 'reparado', 'naoConfirmado', 'devolvido']
export interface VazRua { id: number, data: any, numero: string, tipo: string, sit: Sit, os: string }
export interface Rua { nome: string, brutos: string[], total: number, porSit: { [k in Sit]?: number }, vazamentos: VazRua[] }

export interface Resumo {
  temOS: boolean
  porSit: { [k in Sit]?: number }
  ruas: Rua[]
  apontados: number
  validados: number
  confirmados: number
  reparados: number
  comOS: number | null // null = campo num_os ainda não existe
  devolvidos: number | null
  km: number
  relatorios: number
  diasTrabalhados: number
  ligacoes: number
  mensal: Mes[]
  porTipo: Array<{ nome: string, valor: number }> // Local_vaz (Rede, Ramal, Registro…)
  porUvv: Array<{ nome: string, valor: number }> // tipo_vaz (UVV/VV) — só no Excel
  plantas: Rua[]
  tipos: string[] // tipos presentes, do mais ao menos frequente
  tipoPorPlanta: Array<{ planta: string, total: number, porTipo: { [tipo: string]: number } }> // plantas com mais vazamentos × tipo
  porRegional: Array<{ nome: string, valor: number }>
  setores: Setor[]
  campoRegional: string
  tecnicos: Array<{ nome: string, km: number, relatorios: number, ligacoes: number }>
}

const diaBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const dia = (ms: any): string | null => (ms === null || ms === undefined || ms === '') ? null : diaBR.format(new Date(Number(ms)))
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

const vazio = (v: any) => v === null || v === undefined || String(v).trim() === ''
const nomeDe = (f: Fonte, campo: string, v: any): string => {
  if (vazio(v)) return 'Não informado'
  const d = f.dominios[campo]
  return String((d && d[String(v)]) ?? v).trim()
}
const ehSim = (f: Fonte, campo: string, v: any) => !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(f, campo, v).toLowerCase() === 'sim')

function agrupar (f: Fonte, campo: string, top = 8): Array<{ nome: string, valor: number }> {
  const m = new Map<string, number>()
  f.linhas.forEach(l => { const n = nomeDe(f, campo, l[campo]); m.set(n, (m.get(n) || 0) + 1) })
  const lista = [...m.entries()].map(([nome, valor]) => ({ nome, valor })).sort((a, b) => b.valor - a.valor)
  if (lista.length <= top) return lista
  const resto = lista.slice(top - 1).reduce((s, x) => s + x.valor, 0)
  return [...lista.slice(0, top - 1), { nome: 'Outros', valor: resto }]
}

/** Tipo do vazamento = onde foi apontado (Local_vaz: Rede, Ramal, Registro…). UVV/VV (tipo_vaz) é outra classificação. */
export const tipoDe = (oc: Fonte, l: Linha) => nomeDe(oc, 'Local_vaz', l.Local_vaz)

export function situacaoDe (oc: Fonte, l: Linha): Sit {
  if (String(l.status_os || '').toLowerCase() === 'devolvida') return 'devolvido'
  if (ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)) return 'reparado'
  if (ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)) return 'confirmado'
  if (!vazio(l.vaz_confirmado)) return 'naoConfirmado'
  if (!vazio(l.num_os)) return 'osAberta'
  return 'semOS'
}

/** Agrupa os vazamentos por um campo de local (endereco_vaz = ruas, planta_v = plantas), sem diferenciar acento/maiúscula. */
function agruparLocal (oc: Fonte, campo: string, semNome: string): Rua[] {
  const ruas = new Map<string, Rua & { _b: Set<string> }>()
  if (!oc.campos.includes(campo)) return []
  oc.linhas.forEach(l => {
    const bruto = vazio(l[campo]) ? '' : String(l[campo])
    const nome = bruto ? bruto.trim().replace(/\s+/g, ' ') : semNome
    const chave = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    if (!ruas.has(chave)) ruas.set(chave, { nome, brutos: [], total: 0, porSit: {}, vazamentos: [], _b: new Set() })
    const r = ruas.get(chave)
    const sit = situacaoDe(oc, l)
    r.total++; r.porSit[sit] = (r.porSit[sit] || 0) + 1; r._b.add(bruto)
    r.vazamentos.push({ id: l.objectid, data: l.data_rel_v, numero: vazio(l.Num_imovel_vaz) ? '' : String(l.Num_imovel_vaz), tipo: tipoDe(oc, l), sit, os: vazio(l.num_os) ? '' : String(l.num_os) })
  })
  return [...ruas.values()].map(({ _b, ...r }) => ({ ...r, brutos: [..._b], vazamentos: r.vazamentos.sort((a, b) => Number(b.data || 0) - Number(a.data || 0)) }))
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome))
}

export function calcular (oc: Fonte, rel: Fonte, ext: Fonte): Resumo {
  const tem = (f: Fonte, c: string) => f.campos.includes(c)
  const porSit: { [k in Sit]?: number } = {}
  oc.linhas.forEach(l => { const s = situacaoDe(oc, l); porSit[s] = (porSit[s] || 0) + 1 })

  const apontados = oc.linhas.length
  const validados = oc.linhas.filter(l => !vazio(l.vaz_confirmado)).length
  const confirmados = oc.linhas.filter(l => ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)).length
  const reparados = oc.linhas.filter(l => ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)).length
  const comOS = tem(oc, 'num_os') ? oc.linhas.filter(l => !vazio(l.num_os)).length : null
  const devolvidos = tem(oc, 'status_os') ? oc.linhas.filter(l => String(l.status_os || '').toLowerCase() === 'devolvida').length : null

  const km = ext.linhas.reduce((s, l) => s + (Number(l.km_percorrido) || 0), 0)
  const relatorios = rel.linhas.length
  const dias = new Set(rel.linhas.map(l => dia(l.data_relatorio)).filter(Boolean))
  const ligacoes = rel.linhas.reduce((s, l) => s + (Number(l.ligacao_total) || 0), 0)

  // últimos 12 meses com dados
  const mapa = new Map<string, { apontados: number, confirmados: number, naoConfirmados: number, reparados: number, comOS: number, km: number, relatorios: number, diasSet: Set<string>, porTipo: { [t: string]: number } }>()
  const pega = (mes: string) => { if (!mapa.has(mes)) mapa.set(mes, { apontados: 0, confirmados: 0, naoConfirmados: 0, reparados: 0, comOS: 0, km: 0, relatorios: 0, diasSet: new Set(), porTipo: {} }); return mapa.get(mes) }
  oc.linhas.forEach(l => {
    const d = dia(l.data_rel_v); if (!d) return
    const m = pega(d.slice(0, 7)); m.apontados++
    if (ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)) m.confirmados++
    else if (!vazio(l.vaz_confirmado)) m.naoConfirmados++
    if (ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)) m.reparados++
    if (!vazio(l.num_os)) m.comOS++
    const t = tipoDe(oc, l); m.porTipo[t] = (m.porTipo[t] || 0) + 1
  })
  ext.linhas.forEach(l => { const d = dia(l.data_rel_r); if (d) pega(d.slice(0, 7)).km += Number(l.km_percorrido) || 0 })
  rel.linhas.forEach(l => { const d = dia(l.data_relatorio); if (!d) return; const m = pega(d.slice(0, 7)); m.relatorios++; m.diasSet.add(d) })
  const mensal: Mes[] = [...mapa.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-12)
    .map(([mes, v]) => ({
      mes, rotulo: `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`,
      apontados: v.apontados, confirmados: v.confirmados, naoConfirmados: v.naoConfirmados, reparados: v.reparados, comOS: v.comOS, km: v.km, relatorios: v.relatorios, dias: v.diasSet.size, porTipo: v.porTipo
    }))

  // setor = subsetor de abastecimento (Santana, Freguesia do Ó, Pirituba…)
  const campoRegional = tem(oc, 'subsetor_abastecimento_v') ? 'subsetor_abastecimento_v' : (tem(oc, 'regional') ? 'regional' : '')

  // detalhe por setor: situação, assertividade, tipos, ruas/plantas atingidas
  const setores: Setor[] = []
  if (campoRegional) {
    const g = new Map<string, Linha[]>()
    oc.linhas.forEach(l => { const n = nomeDe(oc, campoRegional, l[campoRegional]); if (!g.has(n)) g.set(n, []); g.get(n).push(l) })
    const chave = (v: any) => String(v ?? '').trim().replace(/\s+/g, ' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    g.forEach((ls, nome) => {
      const porSitS: { [k in Sit]?: number } = {}; const tp = new Map<string, number>()
      let conf = 0; let nao = 0; let rep = 0; let ult: number | null = null
      ls.forEach(l => {
        const s = situacaoDe(oc, l); porSitS[s] = (porSitS[s] || 0) + 1
        if (ehSim(oc, 'vaz_confirmado', l.vaz_confirmado)) conf++; else if (!vazio(l.vaz_confirmado)) nao++
        if (ehSim(oc, 'vaz_repaarado', l.vaz_repaarado)) rep++
        const t = tipoDe(oc, l); tp.set(t, (tp.get(t) || 0) + 1)
        const d = Number(l.data_rel_v); if (d && (ult === null || d > ult)) ult = d
      })
      setores.push({
        nome, apontados: ls.length, confirmados: conf, naoConfirmados: nao, reparados: rep, aguardando: ls.length - conf - nao,
        porSit: porSitS, porTipo: [...tp.entries()].map(([n, v]) => ({ nome: n, valor: v })).sort((a, b) => b.valor - a.valor),
        ruas: new Set(ls.filter(l => !vazio(l.endereco_vaz)).map(l => chave(l.endereco_vaz))).size,
        plantas: new Set(ls.filter(l => !vazio(l.planta_v)).map(l => chave(l.planta_v))).size,
        ultimo: ult
      })
    })
    setores.sort((a, b) => b.apontados - a.apontados)
  }

  // plantas e tipo × planta
  const plantas = agruparLocal(oc, 'planta_v', 'Planta não informada')
  const contTipo = new Map<string, number>()
  oc.linhas.forEach(l => { const t = tipoDe(oc, l); contTipo.set(t, (contTipo.get(t) || 0) + 1) })
  const tipos = tem(oc, 'Local_vaz') ? [...contTipo.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]) : []
  const tipoPorPlanta = tipos.length
    ? plantas.slice(0, 12).map(p => {
        const porTipo: { [t: string]: number } = {}
        p.vazamentos.forEach(v => { porTipo[v.tipo] = (porTipo[v.tipo] || 0) + 1 })
        return { planta: p.nome, total: p.total, porTipo }
      })
    : []

  // produção por técnico: relatórios/ligações (RELATÓRIOS) + km (EXTENSÃO)
  const t = new Map<string, { km: number, relatorios: number, ligacoes: number }>()
  const tec = (n: string) => { if (!t.has(n)) t.set(n, { km: 0, relatorios: 0, ligacoes: 0 }); return t.get(n) }
  rel.linhas.forEach(l => { const x = tec(nomeDe(rel, 'lider_tecnico', l.lider_tecnico)); x.relatorios++; x.ligacoes += Number(l.ligacao_total) || 0 })
  ext.linhas.forEach(l => { tec(nomeDe(ext, 'lider_tecnico_r', l.lider_tecnico_r)).km += Number(l.km_percorrido) || 0 })
  const tecnicos = [...t.entries()].map(([nome, v]) => ({ nome, ...v }))
    .filter(x => x.nome !== 'Não informado' || x.km > 0 || x.relatorios > 0)
    .sort((a, b) => b.km - a.km || b.relatorios - a.relatorios).slice(0, 10)

  return {
    temOS: tem(oc, 'num_os'), porSit, ruas: agruparLocal(oc, 'endereco_vaz', 'Rua não informada'),
    plantas, tipos, tipoPorPlanta, porUvv: tem(oc, 'tipo_vaz') ? agrupar(oc, 'tipo_vaz') : [],
    apontados, validados, confirmados, reparados, comOS, devolvidos, km, relatorios,
    diasTrabalhados: dias.size, ligacoes, mensal,
    porTipo: tem(oc, 'Local_vaz') ? agrupar(oc, 'Local_vaz', 99) : [],
    porRegional: campoRegional ? agrupar(oc, campoRegional, 99) : [],
    setores, campoRegional, tecnicos
  }
}
