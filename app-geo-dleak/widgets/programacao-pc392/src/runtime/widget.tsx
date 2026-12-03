import { React, type AllWidgetProps, DataSourceComponent } from 'jimu-core'
import { T, FONTE, fmt, rest, baixarCSV, MESES } from 'widgets/shared-code/pc392'
import { acharProgramacao, BotaoCriarProgramacao, adicionarCampos } from 'widgets/shared-code/configurar'
import { MapaArea } from './mapa-area'

// Programação das inspeções (substitui o ArcGIS Workforce).
// - Programado: tabela PROGRAMAÇÃO (config.tabelaUrl, ou encontrada pela tag pc392-programacao), lida e gravada por REST.
//   Se não existir, o botão "Criar camada automaticamente" cria e compartilha (shared-code/configurar).
// - Realizado: RELATÓRIOS (useDataSources[0]) e EXTENSÃO PERCORRIDA ([1]), cruzando dia + líder técnico (equipe).
//   Consultados direto na camada, sem o filtro do cabeçalho (a semana é escolhida aqui).
// Situação de cada programação: realizada (relatório da equipe no dia, no subsetor programado), parcial (relatório
// em outro subsetor ou km abaixo da meta), não realizada (dia passado sem relatório), pendente (hoje/futuro), cancelada.

export const CAMPOS_PROG: Array<[string, string, string, string]> = [
  ['data_prog', 'Data', 'Data programada', '2026-12-01'],
  ['equipe', 'Texto (100)', 'Líder técnico / equipe — mesmo nome usado nos relatórios', 'NOME DO LÍDER'],
  ['subsetor', 'Texto (100)', 'Subsetor de abastecimento programado', 'SUBSETOR'],
  ['turno', 'Texto (20)', 'Manhã, Tarde, Noite ou Integral', 'Integral'],
  ['tipo_servico', 'Texto (50)', 'Varredura, Pesquisa emergencial, Revisita…', 'Varredura'],
  ['meta_km', 'Número (decimal)', 'Meta de km para o dia (opcional)', '5.5'],
  ['integrantes', 'Texto (500)', 'Demais integrantes da equipe, separados por ";" (opcional)', ''],
  ['observacao', 'Texto (500)', 'Observação (opcional)', 'Exemplo — apagar esta linha'],
  ['status_prog', 'Texto (20)', '"programada" ou "cancelada"', 'programada']
]
const OBRIGATORIOS = ['data_prog', 'equipe', 'subsetor', 'status_prog']
const TURNOS = ['Integral', 'Manhã', 'Tarde', 'Noite']
const TIPOS = ['Varredura', 'Pesquisa emergencial', 'Revisita', 'Outro']
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

interface Prog { oid: number, data: string, equipe: string, subsetor: string, turno: string, tipo: string, meta: number | null, obs: string, status: string, geom?: any, integrantes?: string[] }
interface Real { relatorios: number, km: number, subsetores: Set<string> }
type Sit = 'realizada' | 'parcial' | 'nao' | 'pendente' | 'cancelada'
const SIT: { [k in Sit]: [string, string, string] } = { // rótulo, cor, fundo
  realizada: ['Realizada', '#15803d', '#ecfdf3'],
  parcial: ['Parcial', '#b45309', '#fff7ed'],
  nao: ['Não realizada', '#dc2626', '#fef2f2'],
  pendente: ['Programada', '#334e68', '#f1f4f7'],
  cancelada: ['Cancelada', '#7b8794', '#f5f6f7']
}

// ---------- datas (Brasília, UTC-3) ----------
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const soma = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const diaSem = (iso: string) => new Date(iso + 'T12:00:00Z').getUTCDay()
const segunda = (iso: string) => soma(iso, -((diaSem(iso) + 6) % 7))
const brCurto = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const diaBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
/** data gravada -> AAAA-MM-DD. Datas vindas de CSV ficam à 00:00 UTC: nesse caso vale o dia UTC. */
const isoDe = (ms: any) => { if (ms === null || ms === undefined) return ''; const n = Number(ms); return n % 86400000 === 0 ? new Date(n).toISOString().slice(0, 10) : diaBR.format(new Date(n)) }
const msDe = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 15) // 12:00 em Brasília
// PROGRAMAÇÃO: datas gravadas ao meio-dia de Brasília (ou 00:00 UTC, se vieram de CSV) -> começa às 00:00 UTC
const entre = (campo: string, ini: string, fimExcl: string) => `${campo} >= timestamp '${ini} 00:00:00' AND ${campo} < timestamp '${fimExcl} 03:00:00'`
// RELATÓRIOS/EXTENSÃO: horário real -> dia de Brasília exato (00:00 BRT = 03:00 UTC); senão domingo à noite entra na semana seguinte
const entreBR = (campo: string, ini: string, fimExcl: string) => `${campo} >= timestamp '${ini} 03:00:00' AND ${campo} < timestamp '${fimExcl} 03:00:00'`
const norm = (s: any) => String(s ?? '').trim().toUpperCase()
const url0 = (u: any) => String(u || '').replace(/\/+$/, '')

async function consultar (url: string, where: string, outFields: string[], geometria = false) {
  const linhas: any[] = []
  for (let off = 0; off < 200000;) {
    const r = await rest(`${url}/query`, { where, outFields: outFields.join(','), returnGeometry: geometria ? 'true' : 'false', outSR: 102100, resultOffset: off, resultRecordCount: 2000 })
    const f = r.features || []
    f.forEach((x: any) => linhas.push(geometria ? { ...x.attributes, __geom: x.geometry || null } : x.attributes))
    off += f.length // avança pelo que veio (o serviço pode limitar a página)
    if (!f.length || (f.length < 2000 && !r.exceededTransferLimit)) break
  }
  return linhas
}
const dominio = (def: any, campo: string): { [k: string]: string } | null => {
  const f = (def?.fields || []).find((x: any) => x.name === campo)
  if (f?.domain?.type !== 'codedValue') return null
  const m: any = {}; f.domain.codedValues.forEach((cv: any) => { m[String(cv.code)] = String(cv.name) }); return m
}
const nome = (dom: any, v: any) => { if (v === null || v === undefined || String(v).trim() === '') return ''; return String((dom && dom[String(v)]) ?? v).trim() }

const CSS = `
.ppc{position:relative;height:100%;width:100%;overflow:auto;background:${T.bg};font-family:${FONTE};color:${T.text};padding:12px;box-sizing:border-box}
.ppc *{box-sizing:border-box}
.ppc-card{background:#fff;border:1px solid ${T.border};border-radius:12px;box-shadow:0 1px 2px rgba(16,24,40,.05)}
.ppc-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 18px}
.ppc-top h2{margin:0;font-size:18px;color:${T.navy}}
.ppc-top p{margin:2px 0 0;font-size:12px;color:${T.muted}}
.ppc-nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ppc-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border:1px solid ${T.border};border-radius:8px;background:#fff;color:${T.text};font:inherit;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}
.ppc-btn:hover{border-color:${T.navy}}
.ppc-btn.pri{background:${T.navy};border-color:${T.navy};color:#fff}
.ppc-btn.pri:hover{background:#16303f}
.ppc-btn.ico{width:32px;padding:0;justify-content:center;font-size:15px}
.ppc-btn:disabled{opacity:.5;cursor:not-allowed}
.ppc-sem{font-size:14px;font-weight:700;color:${T.navy};min-width:150px;text-align:center}
.ppc-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:12px}
.ppc-k{padding:12px 16px;border-left:4px solid var(--c)}
.ppc-k .t{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:${T.muted}}
.ppc-k .v{font-size:26px;font-weight:700;margin-top:2px;font-variant-numeric:tabular-nums}
.ppc-k .s{font-size:12px;color:${T.muted}}
.ppc-grade{margin-top:12px;overflow:auto}
.ppc-g{display:grid;min-width:980px}
.ppc-hd{position:sticky;top:0;z-index:1;background:#f7f9fb;border-bottom:1px solid ${T.border};padding:9px 10px;font-size:12px;font-weight:700;color:${T.muted}}
.ppc-hd.hoje{color:${T.accent};background:${T.accentSoft}}
.ppc-hd b{display:block;font-size:15px;color:${T.text}}
.ppc-hd.hoje b{color:${T.accent}}
.ppc-eq{padding:10px;border-bottom:1px solid #eef1f4;font-size:12px;font-weight:700;color:${T.navy};background:#fff;position:sticky;left:0;z-index:0;word-break:break-word}
.ppc-cel{padding:6px;border-bottom:1px solid #eef1f4;border-left:1px solid #f1f4f6;min-height:74px;display:flex;flex-direction:column;gap:6px;position:relative}
.ppc-cel.hoje{background:#f6fbfb}
.ppc-cel .add{opacity:0;border:1px dashed ${T.border};background:none;border-radius:8px;color:${T.muted};font:inherit;font-size:12px;padding:6px;cursor:pointer;transition:opacity .12s}
.ppc-cel:hover .add{opacity:1}
.ppc-cel .add:hover{border-color:${T.navy};color:${T.navy}}
.ppc-it{border:1px solid ${T.border};border-left:4px solid var(--c);border-radius:8px;padding:7px 9px;background:#fff;cursor:pointer;font-size:12px;line-height:1.35;text-align:left;font-family:inherit;color:inherit;width:100%}
.ppc-it:hover{box-shadow:0 2px 8px rgba(16,24,40,.10)}
.ppc-it .s{font-weight:700;font-size:12.5px}
.ppc-it .m{color:${T.muted};font-size:11px}
.ppc-it .r{font-size:11px;margin-top:3px;color:${T.text}}
.ppc-it.canc .s{text-decoration:line-through;color:${T.muted}}
.ppc-it.extra{border-style:dashed;border-left-style:solid;background:#fbfcfd;cursor:default}
.ppc-tag{display:inline-block;font-size:10.5px;font-weight:700;border-radius:999px;padding:1px 8px;margin-top:4px}
.ppc-leg{display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:${T.muted};padding:10px 4px 0}
.ppc-leg span{display:inline-flex;align-items:center;gap:5px}
.ppc-leg i{width:10px;height:10px;border-radius:3px;display:inline-block}
.ppc-vazio{padding:28px;text-align:center;color:${T.muted};font-size:13px}
.ppc-msg{display:flex;align-items:center;justify-content:center;height:100%;color:${T.muted};font-size:13px;text-align:center;padding:20px}
.ppc-dias{display:flex;gap:6px;overflow:auto;padding:12px 0 4px}
.ppc-dias button{flex:none;border:1px solid ${T.border};background:#fff;border-radius:10px;padding:6px 10px;font:inherit;font-size:12px;cursor:pointer;text-align:center;min-width:52px}
.ppc-dias button b{display:block;font-size:15px}
.ppc-dias button.sel{background:${T.navy};border-color:${T.navy};color:#fff}
.ppc-lista{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.ppc-lista h4{margin:8px 0 2px;font-size:12px;color:${T.navy}}
/* modal */
.ppc-fundo{overflow:auto;position:absolute;inset:0;background:rgba(15,23,42,.35);display:flex;align-items:flex-start;justify-content:center;padding:40px 12px;z-index:10}
.ppc-modal.larga{width:min(1080px,100%)}
.ppc-dupla{display:grid;grid-template-columns:minmax(300px,400px) 1fr;gap:18px;align-items:stretch}
.ppc-mapa{display:flex;flex-direction:column;gap:6px;min-height:440px}
.ppc-mapa-t{font-size:11px;font-weight:600;color:${T.muted}}
.ppc-mapa-t small{font-weight:400}
.ppc-mapa-c{flex:1;min-height:380px}
.ppc-semana{position:absolute;inset:0;z-index:9;background:rgba(15,23,42,.35);display:flex;align-items:stretch;justify-content:center;padding:24px 12px}
.ppc-semana>div{width:min(1200px,100%);background:#fff;border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.3);padding:14px 16px;display:flex;flex-direction:column;gap:10px}
@media (max-width:880px){.ppc-dupla{grid-template-columns:1fr}.ppc-mapa{min-height:340px}.ppc-mapa-c{min-height:300px}}
.ppc-modal{width:min(520px,100%);background:#fff;border-radius:14px;box-shadow:0 24px 60px rgba(15,23,42,.3);padding:18px 20px}
.ppc-modal h3{margin:0 0 12px;font-size:16px;color:${T.navy}}
.ppc-form{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px}
.ppc-form label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:${T.muted}}
.ppc-form label.full{grid-column:1 / 3}
.ppc-form input,.ppc-form select,.ppc-form textarea{height:34px;border:1px solid ${T.border};border-radius:8px;padding:0 9px;font:inherit;font-size:13px;color:${T.text};background:#fff}
.ppc-form textarea{height:64px;padding:7px 9px;resize:vertical}
.ppc-form input:focus,.ppc-form select:focus,.ppc-form textarea:focus{outline:2px solid ${T.accentSoft};border-color:${T.accent}}
.ppc-rod{display:flex;justify-content:space-between;gap:8px;margin-top:16px;flex-wrap:wrap}
.ppc-rod .esq,.ppc-rod .dir{display:flex;gap:8px}
.ppc-btn.perigo{color:${T.red};border-color:#f3c4c4}
.ppc-erro{color:${T.red};font-size:12px;margin-top:10px}
.ppc-int{grid-column:1 / 3;display:flex;flex-direction:column;gap:6px}
.ppc-int-t{font-size:11px;font-weight:600;color:${T.muted}}
.ppc-int input{height:34px;border:1px solid ${T.border};border-radius:8px;padding:0 9px;font:inherit;font-size:13px}
.ppc-chips{display:flex;flex-wrap:wrap;gap:6px}
.ppc-chip{display:inline-flex;align-items:center;gap:4px;background:#eaf0f4;color:${T.navy};border-radius:999px;padding:3px 6px 3px 10px;font-size:12px;font-weight:600}
.ppc-chip button{border:0;background:rgba(31,59,77,.12);color:${T.navy};width:18px;height:18px;border-radius:50%;cursor:pointer;font-size:12px;line-height:1;padding:0}
.ppc-real{grid-column:1 / 3;background:#f7f9fb;border-radius:8px;padding:8px 10px;font-size:12px;color:${T.muted}}
/* configuração */
.ppc-setup{max-width:860px;margin:0 auto;padding:22px 24px}
.ppc-setup h2{margin:0 0 4px;color:${T.navy};font-size:18px}
.ppc-setup p,.ppc-setup li{font-size:13px;line-height:1.55}
.ppc-setup table{width:100%;border-collapse:collapse;font-size:12px;margin:10px 0}
.ppc-setup th{text-align:left;color:${T.muted};font-size:11px;border-bottom:1px solid ${T.border};padding:6px}
.ppc-setup td{border-bottom:1px solid #eef1f4;padding:6px}
.ppc-setup code{background:#f1f4f7;border-radius:4px;padding:1px 5px;font-size:12px}
@media (max-width:900px){.ppc-kpis{grid-template-columns:repeat(2,1fr)}}
`

function situacao (p: Prog, r: Real | undefined, hj: string): Sit {
  if (p.status === 'cancelada') return 'cancelada'
  if (r && r.relatorios > 0) {
    const noSub = !p.subsetor || r.subsetores.has(norm(p.subsetor))
    const kmOk = !p.meta || r.km >= p.meta * 0.8
    return noSub && kmOk ? 'realizada' : 'parcial'
  }
  return p.data < hj ? 'nao' : 'pendente'
}

/** Integrantes da equipe (além do líder): escolhe na lista de pessoas dos relatórios ou digita um nome novo. */
function Integrantes ({ valor, opcoes, disabled, onChange }: { valor: string[], opcoes: string[], disabled: boolean, onChange: (v: string[]) => void }) {
  const [txt, setTxt] = React.useState('')
  const add = (n: string) => { const s = n.trim(); if (s && !valor.some(x => norm(x) === norm(s))) onChange([...valor, s]); setTxt('') }
  return (
    <div className='full ppc-int'>
      <span className='ppc-int-t'>Demais integrantes da equipe</span>
      <div className='ppc-chips'>
        {valor.map(n => <span key={n} className='ppc-chip'>{n}{!disabled && <button type='button' aria-label={`Tirar ${n}`} onClick={() => onChange(valor.filter(x => x !== n))}>×</button>}</span>)}
        {!valor.length && <span style={{ color: T.muted, fontSize: 12 }}>Nenhum integrante além do líder.</span>}
      </div>
      {!disabled && (
        <div style={{ display: 'flex', gap: 6 }}>
          <input list='ppc-pessoas' value={txt} placeholder='Nome do integrante (escolha ou digite)' onChange={e => setTxt(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(txt) } }} style={{ flex: 1 }} />
          <button type='button' className='ppc-btn' onClick={() => add(txt)} disabled={!txt.trim()}>+ Adicionar</button>
          <datalist id='ppc-pessoas'>{opcoes.filter(o => !valor.includes(o)).map(o => <option key={o} value={o} />)}</datalist>
        </div>
      )}
    </div>
  )
}

function Setup ({ faltando, erro, webmap, onCriada, camadaRef }: { faltando?: string[], erro?: string, webmap: string, onCriada: (u: string) => void, camadaRef: string }) {
  return (
    <div className='ppc-card ppc-setup' style={{ marginBottom: 12, maxWidth: 'none', padding: '14px 18px' }}>
      <h2 style={{ fontSize: 15 }}>⚙ Falta ativar a programação</h2>
      {faltando?.length
        ? <p style={{ color: T.amber }}>A camada PROGRAMAÇÃO foi encontrada, mas faltam os campos: <b>{faltando.join(', ')}</b>.</p>
        : erro
          ? <p style={{ color: T.red }}>Não foi possível abrir a camada PROGRAMAÇÃO: {erro}</p>
          : <p style={{ margin: '4px 0 10px' }}>A grade abaixo já mostra o <b>realizado</b> (relatórios). Para programar as equipes, <b>desenhando a área de cada uma no mapa</b>, falta a camada PROGRAMAÇÃO. O app cria a camada, compartilha com os grupos do mapa e a coloca no mapa PC 392, para as equipes verem a área no <b>ArcGIS Field Maps</b>:</p>}
      {!faltando?.length && <BotaoCriarProgramacao webmapItemId={webmap} onCriada={onCriada} qualquerCamada={camadaRef} />}
      <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: 'pointer', fontSize: 12, color: T.muted }}>Prefere criar manualmente? Ver passo a passo</summary>
      <ol>
        <li>No ArcGIS Online: <b>Conteúdo → Novo item → Camada de feição → Definir sua própria camada</b> → tipo <b>Polígono</b>.</li>
        <li>Nome do item: <b>PROGRAMAÇÃO PC 392</b>, tag <code>pc392-programacao</code> (é por ela que o app encontra a camada).</li>
        <li>Na aba <b>Dados → Campos</b>, crie os campos da tabela abaixo (nomes exatamente iguais).</li>
        <li>Em <b>Configurações</b>, ative <b>Edição</b> (adicionar, atualizar e excluir) e compartilhe com o mesmo grupo do app.</li>
        <li>Abra o mapa <b>PC 392</b> no Map Viewer, adicione a camada e salve. É esse mapa que as equipes abrem no Field Maps.</li>
      </ol>
      <table>
        <thead><tr><th>Campo</th><th>Tipo</th><th>Para que serve</th></tr></thead>
        <tbody>{CAMPOS_PROG.map(c => <tr key={c[0]}><td><code>{c[0]}</code></td><td>{c[1]}</td><td>{c[2]}</td></tr>)}</tbody>
      </table>
      </details>
    </div>
  )
}

const Widget = (props: AllWidgetProps<any>) => {
  const [progUrl, setProgUrl] = React.useState(url0(props.config?.tabelaUrl))
  const [procurou, setProcurou] = React.useState(!!progUrl)
  const webmap = props.config?.webmapItemId || '699d64937a184cf89462f290d1a8e6c7'
  const uds = (props.useDataSources as any) || []
  const [urls, setUrls] = React.useState<{ rel: string, ext: string }>({ rel: '', ext: '' })
  // sem URL configurada: procura a camada PROGRAMAÇÃO (direto pelo nome do serviço na organização, depois pela busca)
  React.useEffect(() => {
    if (progUrl || !urls.rel) return
    let vivo = true
    acharProgramacao(urls.rel).then(u => { if (vivo) { if (u) setProgUrl(url0(u)); setProcurou(true) } })
    return () => { vivo = false }
  }, [urls.rel])
  const [defs, setDefs] = React.useState<{ rel: any, ext: any, prog: any } | null>(null)
  const [erroCfg, setErroCfg] = React.useState('')
  const [faltando, setFaltando] = React.useState<string[]>([])
  const [ini, setIni] = React.useState(segunda(hoje()))
  const [progs, setProgs] = React.useState<Prog[]>([])
  const [reais, setReais] = React.useState<Map<string, Real>>(new Map())
  const [carregando, setCarregando] = React.useState(false)
  const [erro, setErro] = React.useState('')
  const [opcoes, setOpcoes] = React.useState<{ equipes: string[], subsetores: string[], pessoas: string[] }>({ equipes: [], subsetores: [], pessoas: [] })
  const [form, setForm] = React.useState<null | Partial<Prog>>(null)
  const [salvando, setSalvando] = React.useState(false)
  const [erroForm, setErroForm] = React.useState('')
  const [aviso, setAviso] = React.useState('')
  const raiz = React.useRef<HTMLDivElement>(null)
  const [compacto, setCompacto] = React.useState(false)
  const [diaSel, setDiaSel] = React.useState(hoje())
  const hj = hoje()
  const dias = Array.from({ length: 7 }, (_, i) => soma(ini, i))
  const fim = soma(ini, 7)
  const temArea = defs?.prog?.geometryType === 'esriGeometryPolygon' // camada de polígonos: cada programação tem a área desenhada
  const [mapaSemana, setMapaSemana] = React.useState(false)

  React.useEffect(() => {
    if (!raiz.current) return
    const ro = new (window as any).ResizeObserver((e: any) => { const w = e[0].contentRect.width; if (w > 0) setCompacto(w < 760) })
    ro.observe(raiz.current)
    return () => ro.disconnect()
  }, [])

  // definições das camadas (domínios e campos) + opções de equipe/subsetor
  React.useEffect(() => {
    if (!urls.rel || !urls.ext) return
    let vivo = true
    ;(async () => {
      try {
        const [rel, ext, prog] = await Promise.all([rest(urls.rel, {}), rest(urls.ext, {}), progUrl ? rest(progUrl, {}).catch((e: any) => ({ __erro: String(e?.message || e) })) : Promise.resolve(null)])
        if (!vivo) return
        if (prog?.__erro) setErroCfg(prog.__erro)
        else if (prog) setFaltando(OBRIGATORIOS.filter(c => !(prog.fields || []).some((f: any) => f.name === c)))
        setDefs({ rel, ext, prog: prog?.__erro ? null : prog })
        const dLid = dominio(rel, 'lider_tecnico'); const dSub = dominio(rel, 'subsetor_abastecimento')
        const desde = soma(hoje(), -180)
        const camposRel = (rel.fields || []).map((f: any) => f.name)
        const ult = await consultar(urls.rel, entre('data_relatorio', desde, soma(hoje(), 1)), ['lider_tecnico', 'subsetor_abastecimento', ...['equipe_1', 'equipe_2'].filter(c => camposRel.includes(c))])
        const eq = new Set<string>(dLid ? Object.values(dLid) : []); const sub = new Set<string>(dSub ? Object.values(dSub) : [])
        // pessoas: líderes + integrantes que aparecem nos relatórios (equipe_1 / equipe_2; podem vir vários nomes separados por vírgula)
        const pes = new Set<string>(eq); const dE1 = dominio(rel, 'equipe_1'); const dE2 = dominio(rel, 'equipe_2')
        ult.forEach(l => {
          const a = nome(dLid, l.lider_tecnico); const b = nome(dSub, l.subsetor_abastecimento); if (a) { eq.add(a); pes.add(a) } if (b) sub.add(b)
          ;[nome(dE1, l.equipe_1), nome(dE2, l.equipe_2)].forEach(x => String(x || '').split(/[,;]/).map(s => s.trim()).filter(s => s.length > 2).forEach(s => pes.add(s)))
        })
        const ord = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b, 'pt-BR'))
        if (vivo) setOpcoes({ equipes: ord(eq), subsetores: ord(sub), pessoas: ord(pes) })
      } catch (e) { if (vivo) setErro(String((e as any)?.message || e)) }
    })()
    return () => { vivo = false }
  }, [urls.rel, urls.ext, progUrl])

  const seq = React.useRef(0)
  const carregar = React.useCallback(async () => {
    if (!defs || !urls.rel) return
    const n = ++seq.current
    setCarregando(true); setErro('')
    try {
      const dLid = dominio(defs.rel, 'lider_tecnico'); const dSub = dominio(defs.rel, 'subsetor_abastecimento'); const dLidR = dominio(defs.ext, 'lider_tecnico_r')
      const pP = defs.prog && !faltando.length
        ? consultar(progUrl, entre('data_prog', ini, fim), ['*'], temArea)
        : Promise.resolve([])
      const [p, rel, ext] = await Promise.all([
        pP,
        consultar(urls.rel, entreBR('data_relatorio', ini, fim), ['data_relatorio', 'lider_tecnico', 'subsetor_abastecimento']),
        consultar(urls.ext, entreBR('data_rel_r', ini, fim), ['data_rel_r', 'lider_tecnico_r', 'km_percorrido'])
      ])
      if (n !== seq.current) return
      const oidF = defs.prog?.objectIdField || 'objectid'
      setProgs(p.map((a: any) => ({
        oid: a[oidF] ?? a.OBJECTID ?? a.FID, data: isoDe(a.data_prog), equipe: String(a.equipe ?? '').trim(), subsetor: String(a.subsetor ?? '').trim(),
        turno: a.turno || '', tipo: a.tipo_servico || '', meta: a.meta_km === null || a.meta_km === undefined || a.meta_km === '' ? null : Number(a.meta_km),
        obs: a.observacao || '', status: String(a.status_prog || 'programada').toLowerCase(), geom: a.__geom || null,
        integrantes: String(a.integrantes || '').split(';').map((s: string) => s.trim()).filter(Boolean)
      })).filter((x: Prog) => x.data))
      const m = new Map<string, Real>()
      const pega = (k: string) => { if (!m.has(k)) m.set(k, { relatorios: 0, km: 0, subsetores: new Set() }); return m.get(k) }
      rel.forEach(l => { const d = isoDe(l.data_relatorio); const e = norm(nome(dLid, l.lider_tecnico)); if (!d || !e) return; const r = pega(`${d}|${e}`); r.relatorios++; const s = nome(dSub, l.subsetor_abastecimento); if (s) r.subsetores.add(norm(s)) })
      ext.forEach(l => { const d = isoDe(l.data_rel_r); const e = norm(nome(dLidR, l.lider_tecnico_r)); if (!d || !e) return; pega(`${d}|${e}`).km += Number(l.km_percorrido) || 0 })
      setReais(m)
    } catch (e) { if (n === seq.current) setErro(String((e as any)?.message || e)) } finally { if (n === seq.current) setCarregando(false) }
  }, [defs, faltando, urls, ini, fim, progUrl, temArea])
  React.useEffect(() => { carregar() }, [carregar])

  // ---------- gravação ----------
  const editavel = !!defs?.prog && !faltando.length
  const temIntegrantes = (defs?.prog?.fields || []).some((f: any) => f.name === 'integrantes')
  const criarCampoIntegrantes = async () => {
    if (!window.confirm('Acrescentar o campo "integrantes" na camada PROGRAMAÇÃO? Só adiciona um campo vazio; nada existente é alterado.')) return
    try {
      await adicionarCampos(progUrl, ['integrantes'])
      const novo = await rest(progUrl, {})
      setDefs(d => d ? { ...d, prog: novo } : d)
      setAviso('Campo "integrantes" criado. Já dá para registrar a equipe completa.')
    } catch (e) { setErroForm(`Não foi possível criar o campo: ${(e as any)?.message || e}. É preciso ser dono da camada.`) }
  }
  const feicao = (f: Partial<Prog>, extra: any = {}) => {
    const x: any = { attributes: { ...extra, ...atributos(f) } }
    if (temArea && f.geom?.rings) x.geometry = { ...f.geom, spatialReference: f.geom.spatialReference || { wkid: 102100 } }
    return x
  }
  const atributos = (f: Partial<Prog>) => ({
    data_prog: msDe(f.data), equipe: (f.equipe || '').trim(), subsetor: (f.subsetor || '').trim(), turno: f.turno || '',
    tipo_servico: f.tipo || '', meta_km: f.meta === null || f.meta === undefined || isNaN(Number(f.meta)) ? null : Number(f.meta),
    observacao: f.obs || '', status_prog: f.status || 'programada',
    ...(temIntegrantes ? { integrantes: (f.integrantes || []).join('; ') || null } : {})
  })
  const aplicar = async (corpo: { adds?: any[], updates?: any[], deletes?: number[] }) => {
    const p: any = {}
    if (corpo.adds?.length) p.adds = JSON.stringify(corpo.adds)
    if (corpo.updates?.length) p.updates = JSON.stringify(corpo.updates)
    if (corpo.deletes?.length) p.deletes = corpo.deletes.join(',')
    const r = await rest(`${progUrl}/applyEdits`, p)
    const falhas = [...(r.addResults || []), ...(r.updateResults || []), ...(r.deleteResults || [])].filter((x: any) => !x.success)
    if (falhas.length) throw new Error(falhas[0]?.error?.description || 'o ArcGIS recusou a alteração')
  }
  const salvar = async (extra?: Partial<Prog>) => {
    if (!form) return
    const f = { ...form, ...extra }
    if (!f.data || !(f.equipe || '').trim() || !(f.subsetor || '').trim()) { setErroForm('Preencha data, equipe e subsetor.'); return }
    if (temArea && !f.geom?.rings && f.status !== 'cancelada') { setErroForm('Desenhe a área de trabalho no mapa: é ela que a equipe vê no Field Maps.'); return }
    setSalvando(true); setErroForm('')
    try {
      const oidF = defs.prog.objectIdField || 'objectid'
      if (f.oid) await aplicar({ updates: [feicao(f, { [oidF]: f.oid })] })
      else await aplicar({ adds: [feicao(f)] })
      setForm(null); setAviso(extra?.status === 'cancelada' ? 'Programação cancelada.' : 'Programação salva.')
      carregar()
    } catch (e) { setErroForm(String((e as any)?.message || e)) } finally { setSalvando(false) }
  }
  const excluir = async () => {
    if (!form?.oid || !window.confirm('Excluir esta programação? Prefira "Cancelar" para manter o histórico.')) return
    setSalvando(true)
    try { await aplicar({ deletes: [form.oid] }); setForm(null); setAviso('Programação excluída.'); carregar() } catch (e) { setErroForm(String((e as any)?.message || e)) } finally { setSalvando(false) }
  }
  const copiarAnterior = async () => {
    try {
      const ant = await consultar(progUrl, entre('data_prog', soma(ini, -7), ini), ['*'], temArea)
      const validas = ant.filter((a: any) => String(a.status_prog || '').toLowerCase() !== 'cancelada')
      if (!validas.length) { setAviso('A semana anterior não tem programações para copiar.'); return }
      if (!window.confirm(`Copiar ${validas.length} programações da semana anterior para esta semana?`)) return
      await aplicar({
        adds: validas.map((a: any) => feicao({
          data: soma(isoDe(a.data_prog), 7), equipe: a.equipe, subsetor: a.subsetor, turno: a.turno, tipo: a.tipo_servico,
          meta: a.meta_km, obs: a.observacao, status: 'programada', geom: a.__geom, integrantes: String(a.integrantes || '').split(';').map((s: string) => s.trim()).filter(Boolean)
        }))
      })
      setAviso(`${validas.length} programações copiadas.`); carregar()
    } catch (e) { setAviso(`Não foi possível copiar: ${(e as any)?.message || e}`) }
  }

  // ---------- montagem da semana ----------
  const real = (d: string, e: string) => reais.get(`${d}|${norm(e)}`)
  const programadosNaSemana = new Set(progs.filter(p => p.status !== 'cancelada').map(p => `${p.data}|${norm(p.equipe)}`))
  const extras: Array<{ data: string, equipe: string, r: Real }> = []
  const naSemana = (k: string) => { const d = k.slice(0, 10); return d >= ini && d < fim }
  reais.forEach((r, k) => { if (naSemana(k) && !programadosNaSemana.has(k)) { const [data, eq] = k.split('|'); extras.push({ data, equipe: eq, r }) } })
  const nomesEq = new Map<string, string>()
  progs.forEach(p => nomesEq.set(norm(p.equipe), p.equipe))
  opcoes.equipes.forEach(e => { if (!nomesEq.has(norm(e))) nomesEq.set(norm(e), e) })
  const equipesSemana = [...new Set([...progs.map(p => norm(p.equipe)), ...extras.map(x => x.equipe)])]
    .sort((a, b) => (nomesEq.get(a) || a).localeCompare(nomesEq.get(b) || b, 'pt-BR'))

  const ativos = progs.filter(p => p.status !== 'cancelada')
  const sits = ativos.map(p => situacao(p, real(p.data, p.equipe), hj))
  const vencidas = ativos.filter(p => p.data <= hj).length
  const feitas = sits.filter(s => s === 'realizada').length
  const parciais = sits.filter(s => s === 'parcial').length
  const kmMeta = ativos.reduce((s, p) => s + (p.meta || 0), 0)
  const kmReal = [...reais.entries()].filter(([k]) => naSemana(k)).reduce((s, [, r]) => s + r.km, 0)

  const rotuloSemana = `${brCurto(ini)} a ${brCurto(soma(ini, 6))} · ${MESES[+soma(ini, 6).slice(5, 7) - 1]}/${soma(ini, 6).slice(0, 4)}`
  const exportar = () => {
    const L: any[][] = [['Programação PC 392', rotuloSemana], [], ['Data', 'Equipe (líder)', 'Integrantes', 'Subsetor', 'Turno', 'Tipo', 'Meta km', 'Situação', 'Relatórios', 'Km realizado', 'Observação']]
    progs.slice().sort((a, b) => a.data < b.data ? -1 : 1).forEach(p => {
      const r = real(p.data, p.equipe)
      L.push([brCurto(p.data), p.equipe, (p.integrantes || []).join('; '), p.subsetor, p.turno, p.tipo, p.meta ?? '', SIT[situacao(p, r, hj)][0], r?.relatorios || 0, r ? Number(r.km.toFixed(2)) : 0, p.obs])
    })
    extras.forEach(x => L.push([brCurto(x.data), nomesEq.get(x.equipe) || x.equipe, [...x.r.subsetores].join(' / '), '', '', '', 'Sem programação', x.r.relatorios, Number(x.r.km.toFixed(2)), '']))
    baixarCSV(`programacao_pc392_${ini}.csv`, L)
  }

  const Item = ({ p }: { p: Prog }) => {
    const r = real(p.data, p.equipe); const s = situacao(p, r, hj); const [rot, cor, fundo] = SIT[s]
    return (
      <button type='button' className={`ppc-it ${s === 'cancelada' ? 'canc' : ''}`} style={{ '--c': cor } as any} onClick={() => { setErroForm(''); setForm({ ...p }) }} title='Abrir para editar'>
        <div className='s'>{p.subsetor || '—'}</div>
        <div className='m'>{[p.turno, p.tipo, p.meta ? `meta ${fmt(p.meta, 1)} km` : ''].filter(Boolean).join(' · ')}</div>
        {!!p.integrantes?.length && <div className='m' title={p.integrantes.join(', ')}>👥 +{p.integrantes.length} {p.integrantes.length === 1 ? 'integrante' : 'integrantes'}</div>}
        {r && r.relatorios > 0 && <div className='r'>✓ {fmt(r.km, 1)} km · {r.relatorios} relat.</div>}
        <span className='ppc-tag' style={{ color: cor, background: fundo }}>{rot}</span>
      </button>
    )
  }
  const Extra = ({ x }: { x: { data: string, equipe: string, r: Real } }) => (
    <div className='ppc-it extra' style={{ '--c': '#94a3b8' } as any} title='A equipe trabalhou neste dia sem programação cadastrada'>
      <div className='s' style={{ fontWeight: 600 }}>{[...x.r.subsetores].join(' / ') || 'Subsetor não informado'}</div>
      <div className='r'>{fmt(x.r.km, 1)} km · {x.r.relatorios} relat.</div>
      <span className='ppc-tag' style={{ color: T.muted, background: '#f1f4f7' }}>Sem programação</span>
    </div>
  )
  const novo = (data: string, equipe = '') => { setErroForm(''); setForm({ data, equipe, subsetor: '', turno: 'Integral', tipo: 'Varredura', meta: null, obs: '', status: 'programada', integrantes: [] }) }

  // ---------- renderização ----------
  const fontes = uds.map((u: any, i: number) => (
    <DataSourceComponent key={i} useDataSource={u} widgetId={props.id}
      onDataSourceCreated={(ds: any) => setUrls(x => i === 0 ? { ...x, rel: url0(ds.url) } : { ...x, ext: url0(ds.url) })} />
  ))
  if (uds.length < 2) return <div className='ppc'><style>{CSS}</style><div className='ppc-msg'>Configure as fontes RELATÓRIOS e EXTENSÃO PERCORRIDA.</div></div>

  const semCamada = !progUrl || erroCfg || faltando.length > 0
  return (
    <div className='jimu-widget ppc' ref={raiz}>
      <style>{CSS}</style>
      {fontes}
      {semCamada && defs && procurou && <Setup faltando={faltando} erro={erroCfg} webmap={webmap} camadaRef={urls.rel} onCriada={u => { setErroCfg(''); setFaltando([]); setProgUrl(url0(u)); setAviso('Camada PROGRAMAÇÃO criada, compartilhada e colocada no mapa PC 392 (Field Maps). Já pode programar desenhando as áreas.') }} />}
      {(
        <>
          <div className='ppc-card ppc-top'>
            <div>
              <h2>Programação das inspeções</h2>
              <p>Programado × realizado por equipe · o realizado vem dos relatórios e da extensão percorrida</p>
            </div>
            <div className='ppc-nav'>
              <button type='button' className='ppc-btn ico' onClick={() => setIni(soma(ini, -7))} title='Semana anterior'>‹</button>
              <span className='ppc-sem'>{rotuloSemana}</span>
              <button type='button' className='ppc-btn ico' onClick={() => setIni(soma(ini, 7))} title='Próxima semana'>›</button>
              <button type='button' className='ppc-btn' onClick={() => { setIni(segunda(hj)); setDiaSel(hj) }}>Hoje</button>
              {editavel && <button type='button' className='ppc-btn' onClick={copiarAnterior} title='Repete as programações da semana anterior nesta semana'>⧉ Copiar semana anterior</button>}
              {temArea && <button type='button' className='ppc-btn' onClick={() => setMapaSemana(true)} title='Todas as áreas programadas nesta semana, coloridas pela situação'>🗺 Mapa da semana</button>}
              <button type='button' className='ppc-btn' onClick={exportar}>⬇ Excel</button>
              {editavel && <button type='button' className='ppc-btn pri' onClick={() => novo(dias.includes(hj) ? hj : ini)}>+ Nova programação</button>}
            </div>
          </div>

          <div className='ppc-kpis'>
            <div className='ppc-card ppc-k' style={{ '--c': T.navy } as any}><div className='t'>Programadas</div><div className='v'>{fmt(ativos.length)}</div><div className='s'>{fmt(new Set(ativos.map(p => norm(p.equipe))).size)} equipes na semana</div></div>
            <div className='ppc-card ppc-k' style={{ '--c': SIT.realizada[1] } as any}><div className='t'>Aderência</div><div className='v'>{vencidas ? `${fmt(feitas / vencidas * 100, 0)}%` : '—'}</div><div className='s'>{feitas} realizadas{parciais ? ` · ${parciais} parciais` : ''} de {vencidas} até hoje</div></div>
            <div className='ppc-card ppc-k' style={{ '--c': SIT.nao[1] } as any}><div className='t'>Não realizadas</div><div className='v'>{fmt(sits.filter(s => s === 'nao').length)}</div><div className='s'>dias passados sem relatório da equipe</div></div>
            <div className='ppc-card ppc-k' style={{ '--c': '#334e68' } as any}><div className='t'>Km realizado</div><div className='v'>{fmt(kmReal, 1)}</div><div className='s'>{kmMeta ? `meta da semana: ${fmt(kmMeta, 1)} km (${fmt(kmReal / kmMeta * 100, 0)}%)` : `${extras.length} dias de trabalho sem programação`}</div></div>
          </div>

          {aviso && <div style={{ marginTop: 10, fontSize: 12, color: T.green }} onClick={() => setAviso('')}>{aviso}</div>}
          {erro && <div className='ppc-erro'>Erro ao carregar: {erro}</div>}

          {compacto
            ? (
              <div>
                <div className='ppc-dias'>
                  {dias.map(d => <button key={d} type='button' className={d === diaSel ? 'sel' : ''} onClick={() => setDiaSel(d)}>{DIAS[diaSem(d)]}<b>{d.slice(8, 10)}</b></button>)}
                </div>
                <div className='ppc-lista'>
                  {(() => {
                    const d = dias.includes(diaSel) ? diaSel : ini
                    const ps = progs.filter(p => p.data === d); const xs = extras.filter(x => x.data === d)
                    if (!ps.length && !xs.length) return <div className='ppc-card ppc-vazio'>Nada programado em {brCurto(d)}.{editavel && <><br /><button type='button' className='ppc-btn' style={{ marginTop: 10 }} onClick={() => novo(d)}>+ Programar</button></>}</div>
                    const eqs = [...new Set([...ps.map(p => norm(p.equipe)), ...xs.map(x => x.equipe)])]
                    return eqs.map(e => (
                      <div key={e}>
                        <h4>{nomesEq.get(e) || e}</h4>
                        <div className='ppc-lista' style={{ marginTop: 4 }}>
                          {ps.filter(p => norm(p.equipe) === e).map(p => <Item key={p.oid} p={p} />)}
                          {xs.filter(x => x.equipe === e).map(x => <Extra key={x.data + x.equipe} x={x} />)}
                        </div>
                      </div>
                    ))
                  })()}
                </div>
              </div>
              )
            : (
              <div className='ppc-card ppc-grade'>
                {carregando && !progs.length && !reais.size
                  ? <div className='ppc-vazio'>Carregando a semana…</div>
                  : (
                    <div className='ppc-g' style={{ gridTemplateColumns: `170px repeat(7, minmax(118px, 1fr))` }}>
                      <div className='ppc-hd'>Equipe</div>
                      {dias.map(d => <div key={d} className={`ppc-hd ${d === hj ? 'hoje' : ''}`}>{DIAS[diaSem(d)]}<b>{brCurto(d)}</b></div>)}
                      {equipesSemana.length === 0 && (
                        <div style={{ gridColumn: '1 / 9' }} className='ppc-vazio'>
                          Nenhuma programação nem relatório nesta semana.
                          {editavel && <><br /><button type='button' className='ppc-btn pri' style={{ marginTop: 10 }} onClick={() => novo(dias.includes(hj) ? hj : ini)}>+ Nova programação</button></>}
                        </div>
                      )}
                      {equipesSemana.map(e => (
                        <React.Fragment key={e}>
                          <div className='ppc-eq'>{nomesEq.get(e) || e}</div>
                          {dias.map(d => (
                            <div key={d} className={`ppc-cel ${d === hj ? 'hoje' : ''}`}>
                              {progs.filter(p => p.data === d && norm(p.equipe) === e).map(p => <Item key={p.oid} p={p} />)}
                              {extras.filter(x => x.data === d && x.equipe === e).map(x => <Extra key={x.data + x.equipe} x={x} />)}
                              {editavel && <button type='button' className='add' onClick={() => novo(d, nomesEq.get(e) || e)}>+ programar</button>}
                            </div>
                          ))}
                        </React.Fragment>
                      ))}
                    </div>
                    )}
              </div>
              )}
          <div className='ppc-leg'>
            {(['realizada', 'parcial', 'nao', 'pendente', 'cancelada'] as Sit[]).map(s => <span key={s}><i style={{ background: SIT[s][1] }} />{SIT[s][0]}</span>)}
            <span><i style={{ background: '#fff', border: '1px dashed #94a3b8' }} />Trabalho sem programação</span>
            <span>· Parcial = relatório em outro subsetor ou abaixo de 80% da meta de km</span>
          </div>
        </>
      )}

      {mapaSemana && (
        <div className='ppc-semana' onMouseDown={e => { if (e.target === e.currentTarget) setMapaSemana(false) }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 16, color: T.navy }}>Áreas programadas · {rotuloSemana}</h3>
              <div className='ppc-leg' style={{ padding: 0 }}>
                {(['realizada', 'parcial', 'nao', 'pendente'] as Sit[]).map(s => <span key={s}><i style={{ background: SIT[s][1] }} />{SIT[s][0]}</span>)}
                <button type='button' className='ppc-btn' onClick={() => setMapaSemana(false)}>Fechar</button>
              </div>
            </div>
            <div style={{ flex: 1, minHeight: 420 }}>
              <MapaArea webmap={webmap} editar={false}
                outras={progs.filter(p => p.geom && p.status !== 'cancelada').map(p => {
                  const s = situacao(p, real(p.data, p.equipe), hj)
                  return { geom: p.geom, rotulo: `${p.equipe} · ${brCurto(p.data)}`, cor: SIT[s][1] }
                })} />
            </div>
            {!progs.some(p => p.geom) && <div style={{ fontSize: 12, color: T.muted }}>Nenhuma programação desta semana tem área desenhada.</div>}
          </div>
        </div>
      )}

      {form && (
        <div className='ppc-fundo' onMouseDown={e => { if (e.target === e.currentTarget && !salvando) setForm(null) }}>
          <div className={`ppc-modal ${temArea ? 'larga' : ''}`} role='dialog' aria-label='Programação'>
            <h3>{form.oid ? 'Editar programação' : 'Nova programação'}</h3>
            <datalist id='ppc-eqs'>{opcoes.equipes.map(e => <option key={e} value={e} />)}</datalist>
            <datalist id='ppc-subs'>{opcoes.subsetores.map(e => <option key={e} value={e} />)}</datalist>
            <div className={temArea ? 'ppc-dupla' : ''}>
            <div className='ppc-form'>
              <label>Data<input type='date' value={form.data || ''} onChange={e => setForm({ ...form, data: e.target.value })} disabled={!editavel} /></label>
              <label>Turno<select value={form.turno || ''} onChange={e => setForm({ ...form, turno: e.target.value })} disabled={!editavel}>{TURNOS.map(t => <option key={t}>{t}</option>)}</select></label>
              <label className='full'>Equipe (líder técnico)
                {opcoes.equipes.length
                  ? (
                    <select value={form.equipe || ''} onChange={e => setForm({ ...form, equipe: e.target.value })} disabled={!editavel}>
                      <option value=''>Escolha a equipe…</option>
                      {form.equipe && !opcoes.equipes.some(x => norm(x) === norm(form.equipe)) && <option value={form.equipe}>{form.equipe} (não aparece nos relatórios)</option>}
                      {opcoes.equipes.map(x => <option key={x} value={x}>{x}</option>)}
                    </select>
                    )
                  : <input list='ppc-eqs' value={form.equipe || ''} onChange={e => setForm({ ...form, equipe: e.target.value })} placeholder='Use o mesmo nome dos relatórios' disabled={!editavel} />}
              </label>
              <label className='full'>Subsetor<input list='ppc-subs' value={form.subsetor || ''} onChange={e => setForm({ ...form, subsetor: e.target.value })} disabled={!editavel} /></label>
              <label>Tipo de serviço<select value={form.tipo || ''} onChange={e => setForm({ ...form, tipo: e.target.value })} disabled={!editavel}>{TIPOS.map(t => <option key={t}>{t}</option>)}</select></label>
              <label>Meta de km (opcional)<input type='number' min='0' step='0.1' value={form.meta ?? ''} onChange={e => setForm({ ...form, meta: e.target.value === '' ? null : Number(e.target.value) })} disabled={!editavel} /></label>
              {temIntegrantes
                ? <Integrantes valor={form.integrantes || []} opcoes={opcoes.pessoas.filter(x => norm(x) !== norm(form.equipe || ''))} disabled={!editavel} onChange={v => setForm({ ...form, integrantes: v })} />
                : defs?.prog && editavel && <div className='full ppc-real'>Para registrar os demais integrantes, a camada PROGRAMAÇÃO precisa do campo <b>integrantes</b>. <button type='button' className='ppc-btn' style={{ marginLeft: 6 }} onClick={criarCampoIntegrantes}>Adicionar campo</button></div>}
              <label className='full'>Observação<textarea value={form.obs || ''} onChange={e => setForm({ ...form, obs: e.target.value })} disabled={!editavel} /></label>
              {form.oid && form.data && (() => {
                const r = real(form.data, form.equipe || ''); const s = situacao(form as Prog, r, hj)
                return <div className='ppc-real'>Situação: <b style={{ color: SIT[s][1] }}>{SIT[s][0]}</b>{r ? ` · ${r.relatorios} relatório(s), ${fmt(r.km, 1)} km${r.subsetores.size ? `, em ${[...r.subsetores].join(' / ')}` : ''}` : ' · nenhum relatório da equipe neste dia'}</div>
              })()}
            </div>
            {temArea && (
              <div className='ppc-mapa'>
                <div className='ppc-mapa-t'>Área de trabalho <small>a equipe vê esta área no ArcGIS Field Maps{progs.some(p => p.data === form.data && p.oid !== form.oid && p.geom) ? ' · em cinza: outras equipes no mesmo dia' : ''}</small></div>
                <div className='ppc-mapa-c'>
                  <MapaArea
                    key={form.oid || 'novo'} webmap={webmap} editar={editavel} geom={form.geom}
                    outras={progs.filter(p => p.data === form.data && p.oid !== form.oid && p.geom && p.status !== 'cancelada').map(p => ({ geom: p.geom, rotulo: p.equipe, cor: '#64748b' }))}
                    onChange={(g) => setForm(f => f ? { ...f, geom: g } : f)} />
                </div>
              </div>
            )}
            </div>
            {erroForm && <div className='ppc-erro'>{erroForm}</div>}
            <div className='ppc-rod'>
              <div className='esq'>
                {form.oid && editavel && form.status !== 'cancelada' && <button type='button' className='ppc-btn perigo' disabled={salvando} onClick={() => salvar({ status: 'cancelada' })}>Cancelar programação</button>}
                {form.oid && editavel && form.status === 'cancelada' && <button type='button' className='ppc-btn' disabled={salvando} onClick={() => salvar({ status: 'programada' })}>Reativar</button>}
                {form.oid && editavel && <button type='button' className='ppc-btn perigo' disabled={salvando} onClick={excluir}>Excluir</button>}
              </div>
              <div className='dir'>
                <button type='button' className='ppc-btn' disabled={salvando} onClick={() => setForm(null)}>Fechar</button>
                {editavel && <button type='button' className='ppc-btn pri' disabled={salvando} onClick={() => salvar()}>{salvando ? 'Salvando…' : 'Salvar'}</button>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default Widget
