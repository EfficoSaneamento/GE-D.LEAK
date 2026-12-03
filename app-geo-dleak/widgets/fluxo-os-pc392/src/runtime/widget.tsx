import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, S, FONTE, fmt, rest, buscar, atualizarCamada, dataBR, vazio, nomeDe, type Fonte } from 'widgets/shared-code/pc392'
import { MapaPC392 } from 'widgets/shared-code/mapa-pc392'
import { BotaoCriarCampos, acharProgramacao } from 'widgets/shared-code/configurar'

// Fluxo de OS (junta "Abrir OS" e "Validar"): Sem OS → Com OS (em validação) ← Reabertura → Confirmados.
//  • Sem OS / Reabertura: registrar o nº e a data da OS (status_os = aberta) → vai para "Em validação".
//  • Em validação: registrar a resposta do cliente (vaz_confirmado), reparo e observação → "Confirmados"
//    ou devolver para nova OS (status_os = devolvida + motivo) → "Reabertura".
//  • Reabertura: a analista pode programar a revisita (cria/atualiza uma área na camada PROGRAMAÇÃO, tipo "Reabertura",
//    com data, equipe e turno; aparece na página Programação e no Field Maps).
//  • Em qualquer etapa dá para corrigir o tipo do vazamento (Local_vaz: Rede, Ramal, Cavalete…).
// useDataSources: [0] OCORRÊNCIAS (camada). Respeita o filtro do cabeçalho. config.webmapItemId (opcional).

type Etapa = 'semOS' | 'validacao' | 'reabertura' | 'confirmados'
const ETAPAS: Array<{ k: Etapa, n: number, nome: string, sub: string, cor: string }> = [
  { k: 'semOS', n: 1, nome: 'Sem OS', sub: 'vazamentos identificados aguardando OS', cor: S.semOS },
  { k: 'validacao', n: 2, nome: 'Com OS · em validação', sub: 'aguardando a resposta do cliente', cor: S.osAberta },
  { k: 'reabertura', n: 3, nome: 'Reabertura', sub: 'devolvidos: programar revisita e abrir nova OS', cor: S.devolvido },
  { k: 'confirmados', n: 4, nome: 'Confirmados', sub: 'validados pelo cliente', cor: S.confirmado }
]
const CAMPOS = ['objectid', 'data_rel_v', 'endereco_vaz', 'Num_imovel_vaz', 'Local_vaz', 'planta_v', 'subsetor_abastecimento_v', 'lider_tecnico_v',
  'num_os', 'data_os', 'status_os', 'motivo_devolucao', 'vaz_confirmado', 'vaz_repaarado', 'obs_confimacao']
const WEBMAP = '699d64937a184cf89462f290d1a8e6c7'
const hojeISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
const msDe = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 15)
const amanhaISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + 86400000))
const TURNOS = ['Integral', 'Manhã', 'Tarde', 'Noite']
interface Revisita { oid: number, data: any, equipe: string, turno: string, status: string, obs: string }

interface Vaz { id: number, data: any, end: string, num: string, tipo: string, tipoCod: any, planta: string, setor: string, tecnico: string, os: string, dataOS: any, status: string, motivo: string, conf: any, rep: any, obs: string, etapa: Etapa, confSim: boolean, naoConf: boolean, reparado: boolean }

const CSS = `
.fos{height:100%;width:100%;overflow:hidden;background:${T.bg};font-family:${FONTE};color:${T.text};box-sizing:border-box;padding:12px;display:flex;flex-direction:column;gap:12px}
.fos *{box-sizing:border-box}
.fos-card{background:#fff;border:1px solid ${T.border};border-radius:12px;box-shadow:0 1px 2px rgba(16,24,40,.05);min-width:0}
.fos-etapas{display:flex;align-items:stretch;gap:0;flex:none;overflow-x:auto}
.fos-et{flex:1;min-width:170px;text-align:left;border:1px solid ${T.border};border-radius:12px;background:#fff;padding:10px 14px;cursor:pointer;font:inherit;color:inherit;position:relative;overflow:hidden;transition:box-shadow .12s}
.fos-et:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--c)}
.fos-et:hover{box-shadow:0 3px 10px rgba(16,24,40,.08)}
.fos-et.sel{border-color:var(--c);box-shadow:0 0 0 2px var(--c) inset}
.fos-et .n{font-size:11px;font-weight:700;color:${T.muted};letter-spacing:.04em;text-transform:uppercase}
.fos-et .v{font-size:26px;font-weight:700;line-height:1.1;margin-top:2px;font-variant-numeric:tabular-nums}
.fos-et .s{font-size:11.5px;color:${T.muted}}
.fos-seta{flex:none;width:54px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#b8c3cc;font-size:10px;text-align:center;line-height:1.15}
.fos-seta svg{width:40px;height:12px}
.fos-corpo{flex:1;min-height:0;display:grid;grid-template-columns:360px minmax(0,1fr) 380px;gap:12px}
.fos-lista{display:flex;flex-direction:column;padding:12px;min-height:0}
.fos-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
.fos-h b{font-size:14px;color:${T.navy}}
.fos-h small{font-size:11px;color:${T.muted}}
.fos-busca{width:100%;height:32px;border:1px solid ${T.border};border-radius:8px;padding:0 10px;font:inherit;font-size:13px;background:#f7f9fb;margin-bottom:8px}
.fos-busca:focus{outline:none;border-color:${T.accent};background:#fff}
.fos-itens{flex:1;overflow:auto;margin:0 -4px;padding:0 4px;display:flex;flex-direction:column;gap:6px}
.fos-it{display:block;width:100%;text-align:left;border:1px solid ${T.border};border-left:4px solid var(--c);border-radius:9px;background:#fff;padding:8px 10px;cursor:pointer;font:inherit;color:inherit}
.fos-it:hover{background:#f7f9fb}
.fos-it.sel{background:#eaf1f6;border-color:${T.navy};border-left-color:var(--c)}
.fos-it .l1{display:flex;justify-content:space-between;gap:6px;font-size:13px;font-weight:700}
.fos-it .l1 span{font-size:11px;font-weight:400;color:${T.muted}}
.fos-it .l2{font-size:12px;color:${T.text};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fos-it .l3{font-size:11px;color:${T.muted};margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fos-mapa{padding:10px;display:flex;flex-direction:column;min-height:0}
.fos-mapa-c{flex:1;min-height:0}
.fos-painel{padding:14px 16px;overflow:auto;display:flex;flex-direction:column;gap:12px}
.fos-painel h3{margin:0;font-size:17px;color:${T.navy}}
.fos-tag{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 10px}
.fos-dados{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:12.5px}
.fos-dados span{color:${T.muted}}
.fos-box{border:1px solid ${T.border};border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:10px;background:#fbfcfd}
.fos-box .t{font-size:12px;font-weight:700;color:${T.navy};text-transform:uppercase;letter-spacing:.04em}
.fos-campo{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:${T.muted}}
.fos-campo select{height:34px;border:1px solid ${T.border};border-radius:8px;padding:0 8px;font:inherit;font-size:13px;color:${T.text};background:#fff}
.fos-tipo{display:flex;gap:6px;align-items:center}
.fos-tipo select{height:28px;border:1px solid ${T.border};border-radius:6px;padding:0 6px;font:inherit;font-size:12.5px;background:#fff;max-width:170px}
.fos-tipo button{height:28px;border-radius:6px;border:1px solid ${T.navy};background:${T.navy};color:#fff;font:inherit;font-size:12px;font-weight:600;padding:0 10px;cursor:pointer}
.fos-prog{font-size:11px;font-weight:700;color:#5b21b6;background:#f3effe;border-radius:999px;padding:1px 8px;margin-left:6px;white-space:nowrap}
.fos-campo input,.fos-campo textarea{height:34px;border:1px solid ${T.border};border-radius:8px;padding:0 10px;font:inherit;font-size:13px;color:${T.text};background:#fff}
.fos-campo textarea{height:62px;padding:7px 10px;resize:vertical}
.fos-campo input:focus,.fos-campo textarea:focus{outline:2px solid ${T.accentSoft};border-color:${T.accent}}
.fos-par{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fos-sn{display:flex;gap:6px}
.fos-sn button{flex:1;height:34px;border:1px solid ${T.border};border-radius:8px;background:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer;color:${T.text}}
.fos-sn button.on.sim{background:#ecfdf3;border-color:#16a34a;color:#15803d}
.fos-sn button.on.nao{background:#fef2f2;border-color:${T.red};color:${T.red}}
.fos-btn{height:36px;border-radius:8px;border:1px solid ${T.navy};background:${T.navy};color:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:0 14px}
.fos-btn:disabled{opacity:.5;cursor:not-allowed}
.fos-btn.sec{background:#fff;color:${T.navy};border-color:${T.border}}
.fos-btn.perigo{background:#fff;color:${T.red};border-color:#f3c4c4}
.fos-msg{font-size:12.5px;border-radius:8px;padding:8px 10px}
.fos-vazio{flex:1;display:flex;align-items:center;justify-content:center;text-align:center;color:${T.muted};font-size:13px;padding:20px}
.fos-aviso{background:#fff8ed;border:1px solid #fcd9a8;border-radius:10px;padding:10px 12px;font-size:12.5px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.fos-abas{display:none}
@media (max-width:1250px){.fos-corpo{grid-template-columns:320px minmax(0,1fr)}.fos-painel{grid-column:1 / 3;max-height:none}.fos{overflow:auto}.fos-corpo{min-height:900px}}
@media (max-width:760px){.fos-corpo{display:flex;flex-direction:column;min-height:0}.fos-mapa{display:none}.fos-lista{min-height:360px}.fos-et{min-width:130px}.fos-seta{display:none}.fos-etapas{gap:6px}}
`

const Seta = ({ txt, volta }: { txt: string, volta?: boolean }) => (
  <div className='fos-seta'>
    <svg viewBox='0 0 40 12' fill='none' stroke='#b8c3cc' strokeWidth='1.6' strokeLinecap='round'>{volta ? <path d='M38 6H4M9 1.5 4 6l5 4.5' /> : <path d='M2 6h34M31 1.5 36 6l-5 4.5' />}</svg>
    <span>{txt}</span>
  </div>
)

const Widget = (props: AllWidgetProps<any>) => {
  const uds: any[] = (props.useDataSources as any) || []
  const webmap = props.config?.webmapItemId || WEBMAP
  const dsRef = React.useRef<DataSource | null>(null)
  const [fonte, setFonte] = React.useState<Fonte | null>(null)
  const [erro, setErro] = React.useState('')
  const [etapa, setEtapa] = React.useState<Etapa>('semOS')
  const [selId, setSelId] = React.useState<number | null>(null)
  const [busca, setBusca] = React.useState('')
  const [where, setWhere] = React.useState('1=1')
  const [form, setForm] = React.useState<{ os: string, dataOS: string, conf: 'sim' | 'nao' | '', rep: 'sim' | 'nao' | '', obs: string, motivo: string, devolvendo: boolean, tipo: string, pData: string, pEquipe: string, pTurno: string, pObs: string }>({ os: '', dataOS: hojeISO(), conf: '', rep: '', obs: '', motivo: '', devolvendo: false, tipo: '', pData: amanhaISO(), pEquipe: '', pTurno: 'Integral', pObs: '' })
  const [progUrl, setProgUrl] = React.useState('')
  const [revisitas, setRevisitas] = React.useState<Map<number, Revisita>>(new Map())
  const [equipesProg, setEquipesProg] = React.useState<string[]>([])
  const [salvando, setSalvando] = React.useState(false)
  const [msg, setMsg] = React.useState<[string, string] | null>(null)
  const timer = React.useRef<any>(null)
  const seq = React.useRef(0)

  const recarregar = React.useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const ds: any = dsRef.current; if (!ds) return
      const n = ++seq.current
      try {
        const f = await buscar(ds, CAMPOS)
        if (n !== seq.current) return
        setFonte(f); setErro(''); setWhere(String(ds.getCurrentQueryParams?.()?.where || '1=1'))
      } catch (e) { if (n === seq.current) setErro(String((e as any)?.message || e)) }
    }, 250)
  }, [])
  React.useEffect(() => () => clearTimeout(timer.current), [])

  // revisitas já programadas (camada PROGRAMAÇÃO, tipo_servico = 'Reabertura'; o vazamento vai na observação: "EF.VAZ.123 …")
  const carregarRevisitas = React.useCallback(async (url: string) => {
    if (!url) return
    try {
      const r = await rest(`${url}/query`, { where: '1=1', outFields: '*', orderByFields: 'data_prog DESC', resultRecordCount: 2000, returnGeometry: 'false' })
      const m = new Map<number, Revisita>(); const eq = new Set<string>()
      ;(r.features || []).forEach((f: any) => {
        const a = f.attributes || {}
        if (a.equipe) eq.add(String(a.equipe).trim())
        if (!/reabertura/i.test(String(a.tipo_servico || ''))) return
        const id = Number((/EF\.VAZ\.(\d+)/i.exec(String(a.observacao || '')) || [])[1])
        if (!id || m.has(id)) return // a mais recente fica (ordenado por data)
        m.set(id, { oid: a.OBJECTID ?? a.objectid ?? a.FID, data: a.data_prog, equipe: String(a.equipe || ''), turno: String(a.turno || ''), status: String(a.status_prog || 'programada').toLowerCase(), obs: String(a.observacao || '') })
      })
      setRevisitas(m); setEquipesProg([...eq].sort())
    } catch (e) { /* sem acesso à PROGRAMAÇÃO: o bloco mostra o aviso */ }
  }, [])

  const main: any = dsRef.current
  const def = main?.getLayerDefinition?.()
  const oidF = def?.objectIdField || 'objectid'
  const temOS = !!fonte?.campos.includes('num_os') && !!fonte?.campos.includes('status_os')
  // códigos de domínio para Sim / Não (se não houver domínio: 'sim' / 'nao')
  const codigo = (campo: string, re: RegExp, padrao: string) => {
    const cv = (def?.fields || []).find((f: any) => f.name === campo)?.domain?.codedValues?.find((c: any) => re.test(String(c.name)) || re.test(String(c.code)))
    return cv ? cv.code : padrao
  }
  const SIM = { conf: codigo('vaz_confirmado', /^sim$/i, 'sim'), rep: codigo('vaz_repaarado', /^sim$/i, 'sim') }
  const NAO = { conf: codigo('vaz_confirmado', /^n[aã]o$/i, 'nao'), rep: codigo('vaz_repaarado', /^n[aã]o$/i, 'nao') }

  const vaz: Vaz[] = React.useMemo(() => {
    if (!fonte) return []
    const ehSim = (c: string, v: any) => !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(fonte, c, v).toLowerCase() === 'sim')
    return fonte.linhas.map(l => {
      const devolvida = String(l.status_os || '').toLowerCase() === 'devolvida'
      const confSim = ehSim('vaz_confirmado', l.vaz_confirmado)
      const validado = !vazio(l.vaz_confirmado)
      const etapa: Etapa = devolvida ? 'reabertura' : confSim ? 'confirmados' : validado ? 'confirmados' : !vazio(l.num_os) ? 'validacao' : 'semOS'
      return {
        id: l.objectid, data: l.data_rel_v, end: vazio(l.endereco_vaz) ? 'Endereço não informado' : String(l.endereco_vaz).trim(), num: vazio(l.Num_imovel_vaz) ? '' : String(l.Num_imovel_vaz),
        tipo: nomeDe(fonte, 'Local_vaz', l.Local_vaz), tipoCod: l.Local_vaz, planta: vazio(l.planta_v) ? '' : String(l.planta_v), setor: nomeDe(fonte, 'subsetor_abastecimento_v', l.subsetor_abastecimento_v),
        tecnico: nomeDe(fonte, 'lider_tecnico_v', l.lider_tecnico_v), os: vazio(l.num_os) ? '' : String(l.num_os), dataOS: l.data_os, status: String(l.status_os || ''),
        motivo: String(l.motivo_devolucao || ''), conf: l.vaz_confirmado, rep: l.vaz_repaarado, obs: String(l.obs_confimacao || ''),
        etapa, confSim, naoConf: validado && !confSim, reparado: ehSim('vaz_repaarado', l.vaz_repaarado)
      }
    }).sort((a, b) => Number(b.data || 0) - Number(a.data || 0))
  }, [fonte])

  const cont = (k: Etapa) => vaz.filter(v => v.etapa === k).length
  const termo = busca.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  const daEtapa = vaz.filter(v => v.etapa === etapa)
  const lista = daEtapa.filter(v => !termo || `EF.VAZ.${v.id} ${v.end} ${v.os} ${v.planta} ${v.setor}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().includes(termo))
  const sel = vaz.find(v => v.id === selId) || null
  const etapaSel = ETAPAS.find(e => e.k === (sel?.etapa || etapa))

  const escolher = (v: Vaz | null) => {
    setSelId(v ? v.id : null); setMsg(null)
    const rv = v ? revisitas.get(v.id) : null
    setForm({
      os: v?.etapa === 'reabertura' ? '' : (v?.os || ''), dataOS: hojeISO(), conf: '', rep: v?.reparado ? 'sim' : '', obs: v?.obs || '', motivo: '', devolvendo: false,
      tipo: v && !vazio(v.tipoCod) ? String(v.tipoCod) : '',
      pData: rv?.data ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Number(rv.data))) : amanhaISO(),
      pEquipe: rv?.equipe || '', pTurno: rv?.turno || 'Integral', pObs: ''
    })
  }
  // opções de tipo: domínio do campo Local_vaz (ou os valores que já existem na camada)
  const opcoesTipo: Array<{ code: string, name: string }> = (() => {
    const cv = (def?.fields || []).find((f: any) => f.name === 'Local_vaz')?.domain?.codedValues
    if (cv?.length) return cv.map((c: any) => ({ code: String(c.code), name: String(c.name) }))
    return [...new Set((fonte?.linhas || []).map(l => l.Local_vaz).filter(x => !vazio(x)).map(String))].sort().map(x => ({ code: x, name: x }))
  })()
  const equipes = [...new Set([...equipesProg, ...vaz.map(v => v.tecnico).filter(t => t && t !== 'Não informado')])].sort((a, b) => a.localeCompare(b))

  const gravar = async (attrs: any, ok: string, novaEtapa: Etapa) => {
    if (!sel || !main) return
    setSalvando(true); setMsg(null)
    try {
      const url = String(main.url).replace(/\/+$/, '')
      const r = await rest(`${url}/applyEdits`, { updates: JSON.stringify([{ attributes: { [oidF]: sel.id, ...attrs } }]) })
      const res = r.updateResults?.[0]
      if (!res?.success) throw new Error(res?.error?.description || 'o ArcGIS recusou a alteração')
      setMsg([ok, '#15803d'])
      atualizarCamada(main); recarregar()
      setEtapa(novaEtapa)
    } catch (e) { setMsg([`Não foi possível salvar: ${(e as any)?.message || e}`, T.red]) } finally { setSalvando(false) }
  }
  const registrarOS = () => {
    if (!form.os.trim()) { setMsg(['Informe o número da OS.', T.amber]); return }
    gravar({ num_os: form.os.trim(), data_os: msDe(form.dataOS || hojeISO()), status_os: 'aberta' },
      `EF.VAZ.${sel.id}: OS ${form.os.trim()} registrada. Ele foi para "Com OS · em validação".`, 'validacao')
  }
  const validar = () => {
    if (!form.conf) { setMsg(['Informe se o cliente confirmou o vazamento.', T.amber]); return }
    const a: any = { vaz_confirmado: form.conf === 'sim' ? SIM.conf : NAO.conf }
    if (form.rep) a.vaz_repaarado = form.rep === 'sim' ? SIM.rep : NAO.rep
    if (fonte.campos.includes('obs_confimacao')) a.obs_confimacao = form.obs.trim() || null
    gravar(a, form.conf === 'sim' ? `EF.VAZ.${sel.id} confirmado pelo cliente. Ele foi para "Confirmados".` : `EF.VAZ.${sel.id} validado como NÃO confirmado.`, 'confirmados')
  }
  const devolver = () => {
    if (form.motivo.trim().length < 5) { setMsg(['Escreva o motivo da devolução (mínimo 5 letras).', T.amber]); return }
    gravar({ status_os: 'devolvida', motivo_devolucao: form.motivo.trim() }, `EF.VAZ.${sel.id} devolvido. Ele foi para "Reabertura" e volta para a validação quando receber nova OS.`, 'reabertura')
  }
  const trocarTipo = () => {
    if (!form.tipo || form.tipo === String(sel.tipoCod ?? '')) return
    const tf = (def?.fields || []).find((f: any) => f.name === 'Local_vaz')
    const valor = tf && /Integer|SmallInteger|Double|Single/.test(String(tf.type)) ? Number(form.tipo) : form.tipo
    const nome = opcoesTipo.find(o => o.code === form.tipo)?.name || form.tipo
    gravar({ Local_vaz: valor }, `EF.VAZ.${sel.id}: tipo alterado de "${sel.tipo}" para "${nome}".`, sel.etapa)
  }
  const programarRevisita = async () => {
    if (!sel || !main) return
    if (!progUrl) { setMsg(['A camada PROGRAMAÇÃO não foi encontrada. Crie-a na página Programação.', T.amber]); return }
    if (!form.pData) { setMsg(['Informe a data da revisita.', T.amber]); return }
    if (!form.pEquipe.trim()) { setMsg(['Informe a equipe (líder técnico).', T.amber]); return }
    setSalvando(true); setMsg(null)
    try {
      const atual = revisitas.get(sel.id)
      const obs = [`EF.VAZ.${sel.id}`, `${sel.end}${sel.num ? `, ${sel.num}` : ''}`, sel.os ? `OS anterior ${sel.os}` : '', sel.motivo ? `devolvido: ${sel.motivo}` : '', form.pObs.trim()].filter(Boolean).join(' · ').slice(0, 500)
      const attrs: any = { data_prog: msDe(form.pData), equipe: form.pEquipe.trim(), turno: form.pTurno, tipo_servico: 'Reabertura', status_prog: 'programada', observacao: obs, subsetor: sel.setor !== 'Não informado' ? sel.setor : '' }
      let corpo: any
      if (atual) corpo = { updates: JSON.stringify([{ attributes: { OBJECTID: atual.oid, ...attrs } }]) }
      else {
        // área = quadrado de ~60 m em volta do vazamento (aparece no Field Maps e na página Programação)
        const q = await rest(`${String(main.url).replace(/\/+$/, '')}/query`, { where: `${oidF} = ${sel.id}`, returnGeometry: 'true', outSR: 102100, outFields: oidF })
        const g = q.features?.[0]?.geometry
        const f: any = { attributes: attrs }
        if (g && g.x !== undefined) { const d = 30; f.geometry = { rings: [[[g.x - d, g.y - d], [g.x - d, g.y + d], [g.x + d, g.y + d], [g.x + d, g.y - d], [g.x - d, g.y - d]]], spatialReference: { wkid: 102100 } } }
        corpo = { adds: JSON.stringify([f]) }
      }
      const r = await rest(`${progUrl}/applyEdits`, corpo)
      const res = (r.addResults || r.updateResults || [])[0]
      if (!res?.success) throw new Error(res?.error?.description || 'o ArcGIS recusou a programação')
      const [a, m, d] = [form.pData.slice(0, 4), form.pData.slice(5, 7), form.pData.slice(8, 10)]
      setMsg([`Revisita de EF.VAZ.${sel.id} ${atual ? 'reprogramada' : 'programada'} para ${d}/${m}/${a} · ${form.pEquipe.trim()} (${form.pTurno}). Ela aparece na página Programação e no Field Maps.`, '#15803d'])
      await carregarRevisitas(progUrl)
    } catch (e) { setMsg([`Não foi possível programar: ${(e as any)?.message || e}`, T.red]) } finally { setSalvando(false) }
  }
  const cancelarRevisita = async () => {
    const atual = sel && revisitas.get(sel.id); if (!atual || !progUrl) return
    if (!window.confirm(`Cancelar a revisita de EF.VAZ.${sel.id} programada para ${dataBR(atual.data)}?`)) return
    setSalvando(true); setMsg(null)
    try {
      const r = await rest(`${progUrl}/applyEdits`, { updates: JSON.stringify([{ attributes: { OBJECTID: atual.oid, status_prog: 'cancelada' } }]) })
      if (!r.updateResults?.[0]?.success) throw new Error(r.updateResults?.[0]?.error?.description || 'recusado')
      setMsg([`Revisita de EF.VAZ.${sel.id} cancelada.`, '#15803d']); await carregarRevisitas(progUrl)
    } catch (e) { setMsg([`Não foi possível cancelar: ${(e as any)?.message || e}`, T.red]) } finally { setSalvando(false) }
  }
  const marcarReparado = () => gravar({ vaz_repaarado: SIM.rep }, `EF.VAZ.${sel.id} marcado como reparado.`, 'confirmados')
  const abrirGoogle = async () => {
    if (!sel || !main) return
    const janela = window.open('', '_blank')
    try {
      const r = await rest(`${String(main.url).replace(/\/+$/, '')}/query`, { where: `${oidF} = ${sel.id}`, returnGeometry: 'true', outSR: 4326, outFields: oidF })
      const g = r.features?.[0]?.geometry
      if (!g || g.x === undefined) throw new Error('sem localização')
      const dest = `https://www.google.com/maps/search/?api=1&query=${g.y.toFixed(6)},${g.x.toFixed(6)}`
      if (janela) janela.location.href = dest; else window.location.href = dest
    } catch (e) { janela?.close(); setMsg(['Este vazamento não tem localização no mapa.', T.amber]) }
  }

  if (!uds.length) return <div className='fos'><style>{CSS}</style>Configure a camada OCORRÊNCIAS.</div>

  // chamado como função (não como <Componente/>): assim os campos não perdem o foco a cada letra digitada
  const painel = () => {
    if (!sel) return <div className='fos-vazio'>Escolha um vazamento na lista (ou clique num ponto do mapa) para registrar a OS, validar ou devolver.</div>
    const et = ETAPAS.find(e => e.k === sel.etapa)
    return (
      <>
        <div>
          <span className='fos-tag' style={{ color: et.cor, background: `${et.cor}1a` }}>{et.n}. {et.nome}</span>
          <h3 style={{ marginTop: 6 }}>EF.VAZ.{sel.id}</h3>
        </div>
        <div className='fos-dados'>
          <span>Endereço</span><b>{sel.end}{sel.num ? `, ${sel.num}` : ''}</b>
          <span>Apontado em</span><div>{dataBR(sel.data)}{sel.tecnico && sel.tecnico !== 'Não informado' ? ` · ${sel.tecnico}` : ''}</div>
          <span>Tipo</span>
          <div className='fos-tipo'>
            <select value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })} title='Corrigir o tipo do vazamento' disabled={salvando}>
              {vazio(sel.tipoCod) && <option value=''>Não informado</option>}
              {!vazio(sel.tipoCod) && !opcoesTipo.some(o => o.code === String(sel.tipoCod)) && <option value={String(sel.tipoCod)}>{sel.tipo}</option>}
              {opcoesTipo.map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
            </select>
            {form.tipo && form.tipo !== String(sel.tipoCod ?? '') && <button type='button' onClick={trocarTipo} disabled={salvando}>Salvar tipo</button>}
          </div>
          {sel.planta && <><span>Planta</span><div>{sel.planta}</div></>}
          {sel.setor && sel.setor !== 'Não informado' && <><span>Setor</span><div>{sel.setor}</div></>}
          {sel.os && <><span>OS</span><div><b>{sel.os}</b>{sel.dataOS ? ` · aberta em ${dataBR(sel.dataOS)}` : ''}</div></>}
          {sel.etapa === 'confirmados' && <><span>Situação</span><div>{sel.confSim ? 'Confirmado pelo cliente' : 'Não confirmado'}{sel.reparado ? ' · reparado ✓' : ''}</div></>}
        </div>
        {sel.etapa === 'reabertura' && <div className='fos-msg' style={{ background: '#fef2f2', color: T.red }}><b>Devolvido:</b> {sel.motivo || 'motivo não informado'}</div>}

        {(sel.etapa === 'semOS' || sel.etapa === 'reabertura') && (
          <div className='fos-box'>
            <div className='t'>{sel.etapa === 'reabertura' ? 'Registrar nova OS' : 'Registrar OS'}</div>
            <div className='fos-par'>
              <label className='fos-campo'>Nº da OS<input value={form.os} onChange={e => setForm({ ...form, os: e.target.value })} placeholder={sel.etapa === 'reabertura' && sel.os ? `anterior: ${sel.os}` : 'ex.: 123456'} /></label>
              <label className='fos-campo'>Data da OS<input type='date' value={form.dataOS} onChange={e => setForm({ ...form, dataOS: e.target.value })} /></label>
            </div>
            <button type='button' className='fos-btn' disabled={salvando || !temOS} onClick={registrarOS}>{salvando ? 'Salvando…' : 'Registrar OS → enviar para validação'}</button>
          </div>
        )}

        {sel.etapa === 'reabertura' && (() => {
          const rv = revisitas.get(sel.id); const ativa = rv && rv.status !== 'cancelada'
          return (
            <div className='fos-box' style={{ borderColor: '#d9ccfb', background: '#faf8ff' }}>
              <div className='t' style={{ color: '#5b21b6' }}>{ativa ? 'Revisita programada' : 'Programar revisita'}</div>
              {ativa && <div style={{ fontSize: 12.5 }}>📅 <b>{dataBR(rv.data)}</b> · {rv.equipe}{rv.turno ? ` · ${rv.turno}` : ''}. Para mudar, altere abaixo e clique em Reprogramar.</div>}
              {!progUrl && <div style={{ fontSize: 12, color: T.muted }}>A camada PROGRAMAÇÃO ainda não foi encontrada. Crie-a na página <b>Programação</b> para poder programar revisitas.</div>}
              <div className='fos-par'>
                <label className='fos-campo'>Data<input type='date' value={form.pData} onChange={e => setForm({ ...form, pData: e.target.value })} /></label>
                <label className='fos-campo'>Turno<select value={form.pTurno} onChange={e => setForm({ ...form, pTurno: e.target.value })}>{TURNOS.map(t => <option key={t}>{t}</option>)}</select></label>
              </div>
              <label className='fos-campo'>Equipe (líder técnico)<input list='fos-equipes' value={form.pEquipe} onChange={e => setForm({ ...form, pEquipe: e.target.value })} placeholder='escolha ou digite' /></label>
              <datalist id='fos-equipes'>{equipes.map(e => <option key={e} value={e} />)}</datalist>
              <label className='fos-campo'>Orientação para a equipe (opcional)<textarea value={form.pObs} onChange={e => setForm({ ...form, pObs: e.target.value })} placeholder='Ex.: confirmar ponto com geofone, procurar o morador…' /></label>
              <button type='button' className='fos-btn' style={{ background: '#6d28d9', borderColor: '#6d28d9' }} disabled={salvando || !progUrl} onClick={programarRevisita}>{salvando ? 'Salvando…' : ativa ? 'Reprogramar revisita' : '📅 Programar revisita'}</button>
              {ativa && <button type='button' className='fos-btn perigo' disabled={salvando} onClick={cancelarRevisita}>Cancelar revisita</button>}
            </div>
          )
        })()}

        {sel.etapa === 'validacao' && !form.devolvendo && (
          <div className='fos-box'>
            <div className='t'>Validação com o cliente</div>
            <div className='fos-campo'>O cliente confirmou o vazamento?
              <div className='fos-sn'>
                <button type='button' className={`sim ${form.conf === 'sim' ? 'on' : ''}`} onClick={() => setForm({ ...form, conf: 'sim' })}>Sim</button>
                <button type='button' className={`nao ${form.conf === 'nao' ? 'on' : ''}`} onClick={() => setForm({ ...form, conf: 'nao' })}>Não</button>
              </div>
            </div>
            <div className='fos-campo'>O vazamento já foi reparado? (opcional)
              <div className='fos-sn'>
                <button type='button' className={`sim ${form.rep === 'sim' ? 'on' : ''}`} onClick={() => setForm({ ...form, rep: form.rep === 'sim' ? '' : 'sim' })}>Sim</button>
                <button type='button' className={`nao ${form.rep === 'nao' ? 'on' : ''}`} onClick={() => setForm({ ...form, rep: form.rep === 'nao' ? '' : 'nao' })}>Não</button>
              </div>
            </div>
            <label className='fos-campo'>Observação<textarea value={form.obs} onChange={e => setForm({ ...form, obs: e.target.value })} /></label>
            <button type='button' className='fos-btn' disabled={salvando} onClick={validar}>{salvando ? 'Salvando…' : 'Salvar validação'}</button>
            <button type='button' className='fos-btn perigo' disabled={salvando || !temOS} onClick={() => setForm({ ...form, devolvendo: true })}>↩ Devolver para nova OS</button>
          </div>
        )}
        {sel.etapa === 'validacao' && form.devolvendo && (
          <div className='fos-box' style={{ borderColor: '#f3c4c4', background: '#fffafa' }}>
            <div className='t' style={{ color: T.red }}>Devolver para nova OS</div>
            <label className='fos-campo'>Motivo (obrigatório)<textarea autoFocus value={form.motivo} onChange={e => setForm({ ...form, motivo: e.target.value })} placeholder='Ex.: OS aberta para o endereço errado; vazamento não localizado…' /></label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type='button' className='fos-btn sec' onClick={() => setForm({ ...form, devolvendo: false, motivo: '' })} disabled={salvando}>Cancelar</button>
              <button type='button' className='fos-btn perigo' style={{ flex: 1 }} onClick={devolver} disabled={salvando}>{salvando ? 'Devolvendo…' : 'Confirmar devolução'}</button>
            </div>
          </div>
        )}
        {sel.etapa === 'confirmados' && sel.confSim && !sel.reparado && (
          <button type='button' className='fos-btn sec' disabled={salvando} onClick={marcarReparado}>✓ Marcar como reparado</button>
        )}
        <button type='button' className='fos-btn sec' onClick={abrirGoogle}>📍 Abrir no Google Maps</button>
      </>
    )
  }

  return (
    <div className='jimu-widget fos'>
      <style>{CSS}</style>
      <DataSourceComponent useDataSource={uds[0]} widgetId={props.id}
        onDataSourceCreated={(ds: any) => { dsRef.current = ds; recarregar(); acharProgramacao(String(ds.url || '')).then(u => { if (u) { setProgUrl(u); carregarRevisitas(u) } }).catch(() => {}) }} onQueryRequired={() => recarregar()} onDataSourceInfoChange={() => recarregar()}
        onCreateDataSourceFailed={() => setErro('Não foi possível abrir a camada OCORRÊNCIAS.')} />

      {fonte && !temOS && main && (
        <div className='fos-aviso'><span><b>O fluxo de OS precisa dos campos de OS</b> (nº da OS, data, status e motivo) na camada OCORRÊNCIAS. Enquanto não existirem, todos aparecem em "Sem OS".</span><BotaoCriarCampos layerUrl={String(main.url || '')} /></div>
      )}

      <div className='fos-etapas'>
        {ETAPAS.map((e, i) => (
          <React.Fragment key={e.k}>
            {i === 1 && <Seta txt='registrar OS' />}
            {i === 2 && <Seta txt='nova OS volta p/ validação' volta />}
            {i === 3 && <Seta txt='validado' />}
            <button type='button' className={`fos-et ${etapa === e.k ? 'sel' : ''}`} style={{ '--c': e.cor } as any} onClick={() => { setEtapa(e.k); escolher(null); setBusca('') }}>
              <div className='n'>{e.n}. {e.nome}</div>
              <div className='v'>{fonte ? fmt(cont(e.k)) : '…'}</div>
              <div className='s'>{e.k === 'confirmados' && fonte ? `${fmt(vaz.filter(v => v.confSim).length)} confirmados · ${fmt(vaz.filter(v => v.naoConf).length)} não · ${vaz.length ? fmt(vaz.filter(v => v.confSim).length / vaz.length * 100, 1) : '—'}% de assertividade` : e.sub}</div>
            </button>
          </React.Fragment>
        ))}
      </div>

      {erro
        ? <div className='fos-vazio' style={{ color: T.red }}>Erro ao carregar: {erro}</div>
        : (
          <div className='fos-corpo'>
            <div className='fos-card fos-lista'>
              <div className='fos-h'><b style={{ color: etapaSel?.cor }}>{etapaSel?.n}. {etapaSel?.nome}</b><small>{fmt(lista.length)} de {fmt(daEtapa.length)}</small></div>
              <input className='fos-busca' placeholder='Buscar EF.VAZ, rua, OS, planta…' value={busca} onChange={e => setBusca(e.target.value)} />
              <div className='fos-itens'>
                {!fonte && <div className='fos-vazio'>Carregando…</div>}
                {fonte && !lista.length && <div className='fos-vazio'>{daEtapa.length ? 'Nada encontrado.' : 'Nenhum vazamento nesta etapa no filtro atual. ✓'}</div>}
                {lista.slice(0, 400).map(v => (
                  <button type='button' key={v.id} className={`fos-it ${selId === v.id ? 'sel' : ''}`} style={{ '--c': ETAPAS.find(e => e.k === v.etapa).cor } as any} onClick={() => escolher(v)}>
                    <div className='l1'><span style={{ fontSize: 13, fontWeight: 700, color: T.text }}>EF.VAZ.{v.id}{v.etapa === 'reabertura' && revisitas.get(v.id) && revisitas.get(v.id).status !== 'cancelada' && <span className='fos-prog'>📅 {dataBR(revisitas.get(v.id).data).slice(0, 5)}</span>}</span><span>{dataBR(v.data)}</span></div>
                    <div className='l2'>{v.end}{v.num ? `, ${v.num}` : ''}</div>
                    <div className='l3'>{[v.tipo !== 'Não informado' ? v.tipo : '', v.planta ? `planta ${v.planta}` : '', v.os ? `OS ${v.os}` : '', v.etapa === 'reabertura' && v.motivo ? `motivo: ${v.motivo}` : '', v.etapa === 'confirmados' ? (v.confSim ? (v.reparado ? 'confirmado · reparado' : 'confirmado') : 'não confirmado') : ''].filter(Boolean).join(' · ')}</div>
                  </button>
                ))}
                {lista.length > 400 && <div className='fos-vazio'>Mostrando 400 de {fmt(lista.length)}. Use a busca ou o filtro do cabeçalho.</div>}
              </div>
            </div>
            <div className='fos-card fos-mapa'>
              <div className='fos-mapa-c'>
                <MapaPC392 webmap={webmap} temOS={temOS} ocWhere={where} focoId={selId}
                  onPonto={p => { const v = vaz.find(x => x.id === Number(p.oid)); if (v) { setEtapa(v.etapa); escolher(v) } }} />
              </div>
            </div>
            <div className='fos-card fos-painel'>
              {painel()}
              {msg && <div className='fos-msg' style={{ background: msg[1] === '#15803d' ? '#ecfdf3' : '#fff8ed', color: msg[1] }}>{msg[0]}</div>}
            </div>
          </div>
          )}
    </div>
  )
}

export default Widget
