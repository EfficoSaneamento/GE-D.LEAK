import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, S, FONTE, fmt, buscar, atualizarCamada, dataBR, vazio, nomeDe, type Fonte } from 'widgets/shared-code/pc392'
import { MapaPC392, SVG_CANO_QUEBRADO, SVG_CANO_REMENDADO } from 'widgets/shared-code/mapa-pc392'

// Central de Monitoramento (no estilo do Falcão): indicadores, avisos de vazamento de REDE e mapa com
// cano quebrado (em alerta) / cano remendado (reparado). Atualiza sozinho a cada 2 minutos.
// useDataSources: [0] OCORRÊNCIAS. Respeita o filtro do cabeçalho.
//
// Volume e valores: o cálculo está pronto, mas só liga quando o engenheiro passar os parâmetros, em config.calculo:
//   { unidade: 'L/h' | 'L/min' | 'm3/h' | 'm3/dia',   // unidade do campo medicao_vaz
//     metodo: 'mensal' | 'tempoReal',                // recuperado = vazão × 720 h por reparado | vazão × horas desde o reparo
//     tarifaM3: 4.04,                                // R$ por m³
//     vazaoPadraoM3h?: { Rede: 0.5, Ramal: 0.1 } }   // opcional: quando medicao_vaz estiver vazio, por tipo (m³/h)
// Desperdiçado = vazão × horas vazando (da detecção ao reparo, ou até agora). Reparo ≈ data da última edição do registro.

const CAMPOS = ['objectid', 'data_rel_v', 'endereco_vaz', 'Num_imovel_vaz', 'Local_vaz', 'vaz_confirmado', 'vaz_repaarado', 'medicao_vaz', 'tipo_vaz', 'EditDate', 'planta_v', 'subsetor_abastecimento_v']
const WEBMAP = '699d64937a184cf89462f290d1a8e6c7'
const ATUALIZA_MS = 120000
const FATOR: { [u: string]: number } = { 'L/h': 0.001, 'L/min': 0.06, 'm3/h': 1, 'm3/dia': 1 / 24 } // -> m³/h

interface Aviso { id: number, estado: 'alerta' | 'ok', quando: any, detectado: any, end: string, num: string, tipo: string, planta: string, setor: string }
const svgUrl = (s: string) => `data:image/svg+xml;utf8,${encodeURIComponent(s)}`

const CSS = `
.mon{height:100%;width:100%;overflow:auto;background:${T.bg};font-family:${FONTE};color:${T.text};box-sizing:border-box;padding:12px;display:flex;flex-direction:column;gap:12px}
.mon *{box-sizing:border-box}
.mon-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:linear-gradient(120deg,#16303f 0%,${T.navy} 45%,#24566b 100%);color:#fff;border-radius:14px;padding:14px 20px}
.mon-top h2{margin:0;font-size:19px}
.mon-top p{margin:2px 0 0;font-size:12px;color:rgba(255,255,255,.72)}
.mon-vivo{display:inline-flex;align-items:center;gap:7px;font-size:12px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:5px 12px}
.mon-vivo i{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 0 0 rgba(74,222,128,.7);animation:monpulso 2s infinite}
@keyframes monpulso{0%{box-shadow:0 0 0 0 rgba(74,222,128,.7)}70%{box-shadow:0 0 0 8px rgba(74,222,128,0)}100%{box-shadow:0 0 0 0 rgba(74,222,128,0)}}
.mon-vivo button{border:0;background:rgba(255,255,255,.16);color:#fff;border-radius:6px;padding:2px 8px;font:inherit;font-size:11px;cursor:pointer}
.mon-kpis{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}
.mon-k{background:#fff;border:1px solid ${T.border};border-radius:12px;padding:12px 14px;position:relative;overflow:hidden;min-width:0}
.mon-k:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--c)}
.mon-k .t{font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:${T.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mon-k .v{font-size:26px;font-weight:700;line-height:1.15;margin-top:4px;font-variant-numeric:tabular-nums}
.mon-k .s{font-size:11.5px;color:${T.muted};margin-top:2px}
.mon-k.pend .v{color:#b8c3cc}
.mon-k.pend .s{color:#b45309}
.mon-corpo{flex:1;min-height:520px;display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:12px}
.mon-card{background:#fff;border:1px solid ${T.border};border-radius:12px;min-width:0;min-height:0}
.mon-mapa{padding:10px;display:flex;flex-direction:column;gap:8px}
.mon-mapa-c{flex:1;min-height:440px}
.mon-leg{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:${T.muted};align-items:center}
.mon-leg img{width:18px;height:18px;vertical-align:-4px;margin-right:5px}
.mon-feed{display:flex;flex-direction:column;padding:12px;min-height:0}
.mon-h{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
.mon-h b{font-size:14px;color:${T.navy}}
.mon-abas{display:flex;background:#eef2f5;border-radius:8px;padding:3px;gap:2px;margin-bottom:8px}
.mon-abas button{flex:1;border:0;background:none;border-radius:6px;padding:5px 8px;font:inherit;font-size:12px;color:${T.muted};cursor:pointer}
.mon-abas button.on{background:#fff;color:${T.navy};font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.12)}
.mon-lista{flex:1;overflow:auto;display:flex;flex-direction:column;gap:6px;margin:0 -4px;padding:0 4px}
.mon-av{display:flex;gap:10px;align-items:flex-start;width:100%;text-align:left;border:1px solid ${T.border};border-radius:10px;background:#fff;padding:9px 10px;cursor:pointer;font:inherit;color:inherit}
.mon-av:hover{background:#f7f9fb}
.mon-av.sel{border-color:${T.navy};background:#eaf1f6}
.mon-av.alerta{border-left:4px solid ${S.devolvido}}
.mon-av.ok{border-left:4px solid #15803d}
.mon-av img{flex:none;width:30px;height:30px}
.mon-av .c{flex:1;min-width:0}
.mon-av .l1{display:flex;justify-content:space-between;gap:6px;font-size:12.5px;font-weight:700}
.mon-av .l1 span{font-weight:400;font-size:11px;color:${T.muted};white-space:nowrap}
.mon-av .l2{font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mon-av .l3{font-size:11px;color:${T.muted};margin-top:2px}
.mon-novo{display:inline-block;font-size:10px;font-weight:700;color:#fff;background:${S.devolvido};border-radius:999px;padding:1px 7px;margin-left:6px;vertical-align:1px}
.mon-vazio{flex:1;display:flex;align-items:center;justify-content:center;color:${T.muted};font-size:13px;text-align:center;padding:20px}
.mon-nota{font-size:11.5px;color:${T.muted};background:#fff8ed;border:1px solid #fcd9a8;border-radius:10px;padding:8px 12px}
@media (max-width:1300px){.mon-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:1000px){.mon-corpo{grid-template-columns:1fr}.mon-mapa-c{min-height:380px}.mon-feed{max-height:600px}}
@media (max-width:620px){.mon-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.mon-mapa{display:none}}
`

/** Método da Viabilidade Técnica P.607-26 (aba "CALC REC VPR_DV"), por vazamento:
 *  vazão Q (m³/h) = Cd · (π/4 · DN²) · √(2·9,8·H) · 3600   — orifício; DN pelo tipo (rede 5 mm, ramal 2 mm, cavalete 1 mm)
 *  volume = Q × 24 h × duração (visível 7 dias = 1 conhecimento + 1 locação + 5 reparo; não visível 9 dias = 1 + 1 + 7)
 *  desperdiçado = soma dos encontrados · recuperado = soma dos reparados. R$ = volume × tarifa (quando houver tarifa). */
export const PADRAO_VIAB = { metodo: 'viabilidade', cd: 0.6, pressaoMca: 52.35, dnRede: 0.005, dnRamal: 0.002, dnCavalete: 0.001, diasVisivel: 7, diasNaoVisivel: 9, tarifaM3: null as number | null }
const vazaoOrificio = (dn: number, h: number, cd: number) => cd * (Math.PI / 4) * dn * dn * Math.sqrt(2 * 9.8 * h) * 3600
function calcularViabilidade (f: Fonte, cfg: any) {
  const p = { ...PADRAO_VIAB, ...cfg }
  const ehSim = (c: string, v: any) => !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(f, c, v).toLowerCase() === 'sim')
  let desperdicado = 0; let recuperado = 0; let semTipo = 0; const porTipo = { rede: 0, ramal: 0, cavalete: 0 }
  f.linhas.forEach(l => {
    const tipo = nomeDe(f, 'Local_vaz', l.Local_vaz)
    if (/fraude/i.test(tipo)) return // fraude não é vazamento físico
    const grupo = /cavalete/i.test(tipo) ? 'cavalete' : /rede/i.test(tipo) ? 'rede' : 'ramal' // ramal, colar de tomada e sem tipo = ramal
    if (!/ramal|colar|rede|cavalete/i.test(tipo)) semTipo++
    porTipo[grupo]++
    const dn = grupo === 'rede' ? p.dnRede : grupo === 'cavalete' ? p.dnCavalete : p.dnRamal
    const visivel = /^vv$/i.test(nomeDe(f, 'tipo_vaz', l.tipo_vaz).trim()) // VV = visível; UVV/sem informação = não visível
    const vol = vazaoOrificio(dn, p.pressaoMca, p.cd) * 24 * (visivel ? p.diasVisivel : p.diasNaoVisivel)
    desperdicado += vol
    if (ehSim('vaz_repaarado', l.vaz_repaarado)) recuperado += vol
  })
  const tarifa = Number(p.tarifaM3) > 0 ? Number(p.tarifaM3) : null
  return { desperdicado, recuperado, valorReal: tarifa ? desperdicado * tarifa : null, receita: tarifa ? recuperado * tarifa : null, tarifa, semVazao: 0, semTipo, metodo: 'viabilidade', p, porTipo }
}

/** Cálculo de volume e valores (só roda quando config.calculo estiver completo). */
function calcular (f: Fonte, cfg: any): any {
  if (cfg?.metodo === 'viabilidade') return calcularViabilidade(f, cfg)
  const unidade = cfg?.unidade; const metodo = cfg?.metodo; const tarifa = Number(cfg?.tarifaM3)
  if (!FATOR[unidade] || !['mensal', 'tempoReal'].includes(metodo) || !(tarifa > 0)) return null
  const padrao: { [t: string]: number } = cfg?.vazaoPadraoM3h || {}
  const agora = Date.now(); const H = 3600000
  let desperdicado = 0; let recuperado = 0; let semVazao = 0
  const ehSim = (c: string, v: any) => !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(f, c, v).toLowerCase() === 'sim')
  f.linhas.forEach(l => {
    const tipo = nomeDe(f, 'Local_vaz', l.Local_vaz)
    const med = Number(l.medicao_vaz)
    const vazao = med > 0 ? med * FATOR[unidade] : (Number(padrao[tipo]) || 0) // m³/h
    if (!vazao) { semVazao++; return }
    const det = Number(l.data_rel_v) || agora
    const reparado = ehSim('vaz_repaarado', l.vaz_repaarado)
    const rep = reparado ? (Number(l.EditDate) || agora) : agora
    desperdicado += vazao * Math.max(0, rep - det) / H
    if (reparado) recuperado += metodo === 'mensal' ? vazao * 720 : vazao * Math.max(0, agora - rep) / H
  })
  return { desperdicado, recuperado, valorReal: desperdicado * tarifa, receita: recuperado * tarifa, tarifa, semVazao, metodo }
}

const Widget = (props: AllWidgetProps<any>) => {
  const uds: any[] = (props.useDataSources as any) || []
  const webmap = props.config?.webmapItemId || WEBMAP
  const dsRef = React.useRef<DataSource | null>(null)
  const [fonte, setFonte] = React.useState<Fonte | null>(null)
  const [where, setWhere] = React.useState('1=1')
  const [erro, setErro] = React.useState('')
  const [quando, setQuando] = React.useState<Date | null>(null)
  const [aba, setAba] = React.useState<'todos' | 'alerta' | 'ok'>('todos')
  const [foco, setFoco] = React.useState<number | null>(null)
  const timer = React.useRef<any>(null); const seq = React.useRef(0)

  const recarregar = React.useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const ds: any = dsRef.current; if (!ds) return
      const n = ++seq.current
      try {
        const f = await buscar(ds, CAMPOS)
        if (n !== seq.current) return
        setFonte(f); setErro(''); setQuando(new Date()); setWhere(String(ds.getCurrentQueryParams?.()?.where || '1=1'))
      } catch (e) { if (n === seq.current) setErro(String((e as any)?.message || e)) }
    }, 250)
  }, [])
  // atualização automática
  React.useEffect(() => {
    const t = setInterval(() => { try { atualizarCamada(dsRef.current) } catch (e) { /* ok */ } recarregar() }, ATUALIZA_MS)
    return () => { clearInterval(t); clearTimeout(timer.current) }
  }, [recarregar])

  const ehSim = (c: string, v: any) => !!fonte && !vazio(v) && (String(v).toLowerCase() === 'sim' || nomeDe(fonte, c, v).toLowerCase() === 'sim')
  const avisos: Aviso[] = React.useMemo(() => {
    if (!fonte) return []
    return fonte.linhas
      .map(l => ({ l, tipo: nomeDe(fonte, 'Local_vaz', l.Local_vaz) }))
      .filter(x => /rede/i.test(x.tipo))
      .map(({ l, tipo }) => {
        const ok = ehSim('vaz_repaarado', l.vaz_repaarado)
        return {
          id: l.objectid, estado: ok ? 'ok' as const : 'alerta' as const, quando: ok ? (l.EditDate || l.data_rel_v) : l.data_rel_v, detectado: l.data_rel_v,
          end: vazio(l.endereco_vaz) ? 'Endereço não informado' : String(l.endereco_vaz).trim(), num: vazio(l.Num_imovel_vaz) ? '' : String(l.Num_imovel_vaz),
          tipo, planta: vazio(l.planta_v) ? '' : String(l.planta_v), setor: nomeDe(fonte, 'subsetor_abastecimento_v', l.subsetor_abastecimento_v)
        }
      })
      .sort((a, b) => Number(b.quando || 0) - Number(a.quando || 0))
  }, [fonte])

  if (!uds.length) return <div className='mon'><style>{CSS}</style>Configure a camada OCORRÊNCIAS.</div>

  const total = fonte?.linhas.length ?? null
  const reparados = fonte ? fonte.linhas.filter(l => ehSim('vaz_repaarado', l.vaz_repaarado)).length : null
  const confirmados = fonte ? fonte.linhas.filter(l => ehSim('vaz_confirmado', l.vaz_confirmado)).length : null
  const calc = fonte ? calcular(fonte, props.config?.calculo) : null
  const emAlerta = avisos.filter(a => a.estado === 'alerta').length
  const lista = avisos.filter(a => aba === 'todos' || a.estado === aba)
  const recente = (ms: any) => ms && Date.now() - Number(ms) < 48 * 3600000
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
  const m3 = (v: number) => `${fmt(v, 0)} m³`
  const pend = 'aguardando parâmetros do engenheiro'
  const Kpi = ({ t, v, s, c, p }: { t: string, v: string, s: string, c: string, p?: boolean }) => (
    <div className={`mon-k ${p ? 'pend' : ''}`} style={{ '--c': c } as any}><div className='t' title={t}>{t}</div><div className='v'>{v}</div><div className='s'>{s}</div></div>
  )

  return (
    <div className='jimu-widget mon'>
      <style>{CSS}</style>
      <DataSourceComponent useDataSource={uds[0]} widgetId={props.id} onDataSourceCreated={(ds) => { dsRef.current = ds; recarregar() }}
        onQueryRequired={() => recarregar()} onCreateDataSourceFailed={() => setErro('Não foi possível abrir a camada OCORRÊNCIAS.')} />

      <div className='mon-top'>
        <div>
          <h2>Central de Monitoramento</h2>
          <p>Vazamentos de rede em tempo real · respeita o filtro do cabeçalho</p>
        </div>
        <span className='mon-vivo'><i />{quando ? `Atualizado às ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · a cada 2 min` : 'Carregando…'}
          <button type='button' onClick={() => { try { atualizarCamada(dsRef.current) } catch (e) { /* ok */ } recarregar() }}>Atualizar</button></span>
      </div>

      <div className='mon-kpis'>
        <Kpi t='Vazamentos encontrados' v={total === null ? '…' : fmt(total)} s={confirmados === null ? '' : `${fmt(confirmados)} confirmados pelo cliente`} c={S.total} />
        <Kpi t='Vazamentos reparados' v={reparados === null ? '…' : fmt(reparados)} s={total ? `${fmt(reparados / total * 100, 1)}% dos encontrados` : ''} c={S.reparado} />
        <Kpi t='Volume desperdiçado' v={calc ? m3(calc.desperdicado) : '—'} s={calc ? (calc.metodo === 'viabilidade' ? 'estimado nos vazamentos encontrados' : 'da detecção ao reparo (ou até agora)') : pend} c={S.devolvido} p={!calc} />
        <Kpi t='Valor real (perda)' v={calc?.valorReal != null ? brl(calc.valorReal) : '—'} s={calc?.valorReal != null ? `a ${brl(calc.tarifa).replace(/,00$/, '')}/m³` : 'aguardando a tarifa por m³'} c={'#b45309'} p={calc?.valorReal == null} />
        <Kpi t='Volume recuperado' v={calc ? m3(calc.recuperado) : '—'} s={calc ? (calc.metodo === 'viabilidade' ? 'estimado nos vazamentos reparados' : calc.metodo === 'mensal' ? 'por mês, com os reparos feitos' : 'desde os reparos') : pend} c={S.osAberta} p={!calc} />
        <Kpi t='Incremento de receita' v={calc?.receita != null ? brl(calc.receita) : '—'} s={calc?.receita != null ? (calc.metodo === 'mensal' ? 'por mês' : 'pelo volume recuperado') : 'aguardando a tarifa por m³'} c={'#15803d'} p={calc?.receita == null} />
      </div>
      {!calc && fonte && <div className='mon-nota'>Volume desperdiçado, valor real, volume recuperado e incremento de receita estão prontos e aparecem assim que forem definidos os parâmetros de cálculo.</div>}
      {calc?.metodo === 'viabilidade' && (
        <details className='mon-nota' style={{ background: '#f7f9fb', borderColor: T.border }}>
          <summary style={{ cursor: 'pointer' }}>Como os volumes são calculados (Viabilidade Técnica P.607-26){calc.tarifa ? '' : ' · valores em R$ aguardando a tarifa por m³'}</summary>
          <div style={{ marginTop: 6, lineHeight: 1.55 }}>
            Vazão de cada vazamento pela fórmula do orifício <b>Q = Cd · a · √(2gH)</b> (Cd {fmt(calc.p.cd, 1)}, pressão média {fmt(calc.p.pressaoMca, 2)} mca), com orifício de <b>{fmt(calc.p.dnRede * 1000)} mm na rede</b>, <b>{fmt(calc.p.dnRamal * 1000)} mm no ramal</b> e <b>{fmt(calc.p.dnCavalete * 1000)} mm no cavalete</b>.
            Volume = Q × 24 h × duração: <b>{calc.p.diasVisivel} dias</b> se visível (VV) e <b>{calc.p.diasNaoVisivel} dias</b> se não visível. Desperdiçado = vazamentos encontrados; recuperado = vazamentos reparados.
            {calc.semTipo > 0 && <> {fmt(calc.semTipo)} vazamentos sem tipo informado foram considerados como ramal; fraudes ficam fora.</>}
          </div>
        </details>
      )}

      {erro
        ? <div className='mon-vazio' style={{ color: T.red }}>Erro ao carregar: {erro}</div>
        : (
          <div className='mon-corpo'>
            <div className='mon-card mon-mapa'>
              <div className='mon-leg'>
                <span><img src={svgUrl(SVG_CANO_QUEBRADO)} alt='' />Vazamento de rede em alerta</span>
                <span><img src={svgUrl(SVG_CANO_REMENDADO)} alt='' />Vazamento de rede reparado</span>
                <span>● demais vazamentos em segundo plano</span>
              </div>
              <div className='mon-mapa-c'>
                <MapaPC392 webmap={webmap} temOS={false} ocWhere={where} focoId={foco} monitor
                  onPonto={p => { const a = avisos.find(x => x.id === Number(p.oid)); setFoco(a ? a.id : Number(p.oid)) }} />
              </div>
            </div>
            <div className='mon-card mon-feed'>
              <div className='mon-h'><b>Avisos · vazamentos de rede</b><small style={{ fontSize: 11, color: T.muted }}>{fmt(avisos.length)} no filtro</small></div>
              <div className='mon-abas' role='tablist'>
                <button type='button' className={aba === 'todos' ? 'on' : ''} onClick={() => setAba('todos')}>Todos ({fmt(avisos.length)})</button>
                <button type='button' className={aba === 'alerta' ? 'on' : ''} onClick={() => setAba('alerta')}>⚠ Em alerta ({fmt(emAlerta)})</button>
                <button type='button' className={aba === 'ok' ? 'on' : ''} onClick={() => setAba('ok')}>✓ Reparados ({fmt(avisos.length - emAlerta)})</button>
              </div>
              <div className='mon-lista'>
                {!fonte && <div className='mon-vazio'>Carregando…</div>}
                {fonte && !lista.length && <div className='mon-vazio'>{aba === 'alerta' ? '✓ Nenhum vazamento de rede em alerta.' : 'Nenhum vazamento de rede no filtro atual.'}</div>}
                {lista.slice(0, 300).map(a => (
                  <button type='button' key={a.id} className={`mon-av ${a.estado} ${foco === a.id ? 'sel' : ''}`} onClick={() => setFoco(foco === a.id ? null : a.id)} title='Ver no mapa'>
                    <img src={svgUrl(a.estado === 'alerta' ? SVG_CANO_QUEBRADO : SVG_CANO_REMENDADO)} alt={a.estado === 'alerta' ? 'Em alerta' : 'Reparado'} />
                    <span className='c'>
                      <span className='l1'>{a.estado === 'alerta' ? '⚠ Vazamento de rede detectado' : '✓ Reparado · ok'}{a.estado === 'alerta' && recente(a.detectado) && <span className='mon-novo'>NOVO</span>}<span>{dataBR(a.quando)}</span></span>
                      <span className='l2' style={{ display: 'block' }}>EF.VAZ.{a.id} · {a.end}{a.num ? `, ${a.num}` : ''}</span>
                      <span className='l3' style={{ display: 'block' }}>{[a.tipo, a.planta ? `planta ${a.planta}` : '', a.setor && a.setor !== 'Não informado' ? a.setor : '', a.estado === 'ok' ? `detectado em ${dataBR(a.detectado)}` : ''].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                ))}
                {lista.length > 300 && <div className='mon-vazio'>Mostrando 300 de {fmt(lista.length)}.</div>}
              </div>
            </div>
          </div>
          )}
    </div>
  )
}

export default Widget
