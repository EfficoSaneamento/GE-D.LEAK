// Código compartilhado dos widgets do app PC 392 (Gerencial, Indicadores, Devolver OS).
import { SessionManager } from 'jimu-core'

export const T = {
  navy: '#1f3b4d', accent: '#0e7c86', accentSoft: '#e6f4f5', text: '#1f2933', muted: '#5f6b76', border: '#dde3e8', bg: '#eef2f5',
  blue: '#2563eb', green: '#16a34a', amber: '#d97706', red: '#dc2626'
}
/** Cor fixa de cada situação do vazamento — a mesma em listas, indicadores, gráficos e etiquetas.
 *  Total/apontados usa T.accent (não é uma situação). */
export const S = {
  semOS: '#d97706', // aguardando OS
  osAberta: '#2563eb', // OS aberta, aguardando validação
  confirmado: '#65a30d', // confirmado pelo cliente
  reparado: '#0f766e', // reparado (verde-azulado: o verde-escuro ficava igual ao "confirmado")
  total: '#334e68', // total de apontados (neutro)
  devolvido: '#dc2626', // devolvido para nova OS
  naoConfirmado: '#5f6b76'
}
export const FONTE ='"Segoe UI", Roboto, Arial, sans-serif'

export type Linha = { [campo: string]: any }
export type Dominios = { [campo: string]: { [code: string]: string } }
export interface Fonte { linhas: Linha[], campos: string[], dominios: Dominios }

/** Lê todas as linhas de um data source do app (respeita os filtros aplicados por outros widgets, ex. filtro do cabeçalho).
 *  Só pede os campos que existem na camada; traz os domínios (código -> nome). */
export async function buscar (ds: any, campos: string[]): Promise<Fonte> {
  const existentes = Object.keys(ds.getSchema()?.fields || {})
  const out = campos.filter(c => existentes.includes(c))
  const dominios: Dominios = {}
  ;(ds.getLayerDefinition?.()?.fields || []).forEach((f: any) => {
    if (out.includes(f.name) && f.domain?.type === 'codedValue') {
      dominios[f.name] = {}
      f.domain.codedValues.forEach((cv: any) => { dominios[f.name][String(cv.code)] = cv.name })
    }
  })
  // Tamanho da página = limite do serviço (maxRecordCount). Pedir mais que o limite fazia o serviço devolver só o limite,
  // mas a página seguinte começava depois do tamanho PEDIDO: pulava registros (ex.: carregava 2.000 de 3.589).
  const oid = ds.getLayerDefinition?.()?.objectIdField || 'objectid'
  const limite = Number(ds.getLayerDefinition?.()?.maxRecordCount) || 1000
  const pagina = async (page: number, tam: number) => ((await ds.query({ where: '1=1', outFields: out.length ? out : ['*'], returnGeometry: false, page, pageSize: tam }))?.records || []).map((x: any) => x.getData())
  const baixar = async (tam: number, total: number) => {
    const linhas: any[] = []
    if (total >= 0) {
      const n = Math.min(500, Math.ceil(total / tam))
      for (let i = 1; i <= n; i += 4) {
        const lote = await Promise.all(Array.from({ length: Math.min(4, n - i + 1) }, (_, k) => pagina(i + k, tam)))
        lote.forEach(l => l.forEach((x: any) => linhas.push(x)))
      }
    } else {
      for (let page = 1; page < 500; page++) {
        const recs = await pagina(page, tam)
        recs.forEach((x: any) => linhas.push(x))
        if (recs.length < tam) break
      }
    }
    return linhas
  }
  let total = -1
  try { const r = await ds.queryCount({ where: '1=1' }); total = Number(r?.count ?? -1) } catch (e) { total = -1 }
  let tam = Math.min(1000, limite)
  let linhas = await baixar(tam, total)
  // conferência: se veio menos que a contagem, o serviço limita a página abaixo do informado -> refaz com o tamanho real
  if (total > 0 && linhas.length < total) {
    const real = (await pagina(1, tam)).length
    if (real > 0 && real < tam) { tam = real; linhas = await baixar(tam, total) }
  }
  // sem duplicados (por segurança, se a ordem do serviço mudar entre páginas)
  const vistos = new Set<any>()
  linhas = linhas.filter(l => { const k = l[oid] ?? l.objectid ?? l.OBJECTID; if (k === undefined) return true; if (vistos.has(k)) return false; vistos.add(k); return true })
  return { linhas, campos: out, dominios }
}

/** Texto do filtro em vigor num data source (para exportações). */
export function filtroAtual (ds: any): string {
  try {
    const w = ds?.getCurrentQueryParams?.()?.where
    if (!w || w === '1=1') return 'nenhum'
    const main = ds?.getMainDataSource?.() || ds
    const dominios: Dominios = {}
    ;(main?.getLayerDefinition?.()?.fields || []).forEach((f: any) => {
      if (f.domain?.type === 'codedValue') { dominios[f.name] = {}; f.domain.codedValues.forEach((cv: any) => { dominios[f.name][String(cv.code)] = String(cv.name) }) }
    })
    return filtroLegivel(String(w), dominios)
  } catch (e) { return 'nenhum' }
}

const ROTULOS: { [k: string]: string } = {
  data_rel_v: 'Data do relato', data_os: 'Data da OS', regional: 'Regional', status_os: 'Status da OS',
  Local_vaz: 'Tipo', tipo_vaz: 'UVV/VV', subsetor_abastecimento_v: 'Setor', planta_v: 'Planta',
  endereco_vaz: 'Endereço', num_os: 'Nº da OS', vaz_confirmado: 'Confirmado', vaz_repaarado: 'Reparado'
}
/** Converte o WHERE gerado pelo filtro do ExB em texto para relatórios (melhor esforço; o que não reconhecer fica como está) */
export function filtroLegivel (sql: string, dominios: Dominios = {}): string {
  const dt = (s: string) => {
    const m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/.exec(s)
    if (!m) return s
    // timestamps do ExB vêm em UTC: converte para o dia de Brasília
    // ...exceto quando já vem no horário local (00:00 / 23:59, camadas com fuso de Brasília)
    if (!m[4] || (m[4] === '00' && m[5] === '00') || (m[4] === '23' && m[5] === '59')) return `${m[3]}/${m[2]}/${m[1]}`
    return dataBR(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))
  }
  let t = sql
    .replace(/\(?\s*1\s*=\s*1\s*\)?\s*(AND\s+)?/gi, '')
    .replace(/(?:timestamp|date)\s*'([^']+)'/gi, (_, v) => dt(v))
    .replace(/\bUPPER\s*\(\s*([\w.]+)\s*\)/gi, '$1')
    .replace(/([\w.]+)\s+BETWEEN\s+(\S+)\s+AND\s+(\S+)/gi, '$1 de $2 a $3')
    .replace(/([\w.]+)\s+NOT\s+IN\s*\(([^)]*)\)/gi, '$1 diferente de $2')
    .replace(/([\w.]+)\s+IN\s*\(([^)]*)\)/gi, '$1 = $2')
    .replace(/([\w.]+)\s+IS\s+NOT\s+NULL/gi, '$1 preenchido')
    .replace(/([\w.]+)\s+IS\s+NULL/gi, '$1 vazio')
    .replace(/([\w.]+)\s+NOT\s+LIKE\s+'%?([^'%]*)%?'/gi, "$1 não contém '$2'")
    .replace(/([\w.]+)\s+LIKE\s+'%?([^'%]*)%?'/gi, "$1 contém '$2'")
    .replace(/\s*<>\s*/g, ' ≠ ').replace(/\s*>=\s*/g, ' ≥ ').replace(/\s*<=\s*/g, ' ≤ ')
    .replace(/\s+AND\s+/gi, ' · ').replace(/\s+OR\s+/gi, ' ou ')
    .replace(/,\s*/g, ', ')
  // códigos de domínio -> nomes (ex.: Tipo = '1' -> Tipo = 'Ramal')
  for (const [campo, dom] of Object.entries(dominios)) {
    t = t.replace(new RegExp(`(\\b${campo}\\b\\s*(?:=|≠|diferente de)\\s*)((?:'[^']*'|-?\\d+(?:\\.\\d+)?)(?:,\\s*(?:'[^']*'|-?\\d+(?:\\.\\d+)?))*)`, 'gi'),
      (_: string, pre: string, vals: string) => pre + vals.split(/,\s*/).map(v => { const k = v.replace(/^'|'$/g, ''); return dom[k] !== undefined ? `'${dom[k]}'` : v }).join(', '))
  }
  for (const [campo, rot] of Object.entries(ROTULOS)) t = t.replace(new RegExp(`\\b${campo}\\b`, 'gi'), rot)
  t = t.replace(/[()]/g, '').replace(/\s+/g, ' ').trim()
  return t || 'nenhum'
}

const diaBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
/** epoch ms -> 'AAAA-MM-DD' no horário de Brasília */
export const dia = (ms: any): string | null => (ms === null || ms === undefined || ms === '') ? null : diaBR.format(new Date(Number(ms)))
export const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const rotuloMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`
export const dataBR = (ms: any) => { const d = dia(ms); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—' }

export const fmt = (n: number, dec = 0) => n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
export const pct = (a: number, b: number) => b > 0 ? `${fmt((a / b) * 100, 1)}%` : '—'
export const vazio = (v: any) => v === null || v === undefined || String(v).trim() === ''
export const nomeDe = (f: Fonte, campo: string, v: any): string => {
  if (vazio(v)) return 'Não informado'
  const d = f.dominios[campo]
  return String((d && d[String(v)]) ?? v).trim()
}
export const ehSim = (f: Fonte, campo: string, v: any) => !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(f, campo, v).toLowerCase() === 'sim')

/** POST na REST do ArcGIS com o token da sessão do app. */
export async function rest (url: string, params: { [k: string]: string | number }): Promise<any> {
  let token: string | null = null
  try {
    const sm = SessionManager.getInstance()
    const s: any = sm.getSessionByUrl(url) || sm.getMainSession()
    token = s ? await s.getToken(url) : null
  } catch (e) { token = null }
  const corpo = new URLSearchParams({ f: 'json' })
  Object.keys(params).forEach(k => { corpo.set(k, String(params[k])) })
  if (token) corpo.set('token', token)
  const r = await fetch(url, { method: 'POST', body: corpo })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const j = await r.json()
  if (j.error) throw new Error(j.error.message || 'erro do ArcGIS')
  return j
}

/** Força listas, mapas e indicadores ligados a esta camada (e às suas data views) a consultarem de novo. */
export function atualizarCamada (ds: any) {
  try {
    const main = ds?.getMainDataSource?.() || ds
    main?.addVersion?.()
    ;(main?.getDataViews?.() || []).forEach((v: any) => v?.addVersion?.())
  } catch (e) { /* sem data source */ }
}

/** Baixa um CSV que abre direto no Excel em português (separador ; e BOM). */
export function baixarCSV (nome: string, linhas: Array<Array<string | number>>) {
  const cel = (v: any) => {
    const s = typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 3, useGrouping: false }) : String(v ?? '')
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const txt = '﻿' + linhas.map(l => l.map(cel).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }))
  a.download = nome
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Abre uma janela só com o HTML do painel e chama a impressão (o usuário escolhe "Salvar como PDF"). */
export function imprimirPainel (titulo: string, css: string, html: string, rodape: string) {
  const w = window.open('', '_blank')
  if (!w) { alert('O navegador bloqueou a janela de impressão. Permita pop-ups para este site.'); return }
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title>
<style>${css}
@page{size:A4 landscape;margin:10mm} body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.no-print{display:none!important} .gpc{height:auto!important;overflow:visible!important}
.imp-cab{font-family:${FONTE};padding:8px 10px 0;color:${T.navy}} .imp-cab h1{font-size:18px;margin:0} .imp-cab p{font-size:11px;color:${T.muted};margin:2px 0 6px}
</style></head><body><div class="imp-cab"><h1>${titulo}</h1><p>${rodape}</p></div>${html}</body></html>`)
  w.document.close()
  w.focus()
  setTimeout(() => { w.print() }, 400)
}
