import { React, type AllWidgetProps, DataSourceComponent, type DataSource } from 'jimu-core'
import { T, FONTE, rest, atualizarCamada, dataBR, vazio } from 'widgets/shared-code/pc392'
import { BotaoCriarCampos } from 'widgets/shared-code/configurar'

// Botão "Devolver para nova OS" (página Validar) + "Abrir no mapa" (Google Maps, útil no celular). useDataSources: [0] OCORRÊNCIAS (camada), [1..] data views usadas nas listas.
// Grava status_os = 'devolvida' + motivo_devolucao no vazamento selecionado; ele sai de Validar e volta para
// "Aguardando OS" em Abrir OS (e para a caixa de entrada do fiscal, se o Survey123 estiver configurado com esse filtro).

const CSS = `
.dvo{height:100%;width:100%;background:#fff;border:1px solid ${T.border};border-radius:8px;box-shadow:0 1px 3px rgba(16,24,40,.08);font-family:${FONTE};color:${T.text};padding:10px 14px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:8px;overflow:auto}
.dvo *{box-sizing:border-box}
.dvo-linha{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dvo-info{flex:1;min-width:180px;font-size:12px;color:${T.muted}}
.dvo-info b{color:${T.text};font-size:13px}
.dvo-btn{border-radius:6px;padding:7px 14px;font-size:13px;font-weight:600;font-family:inherit;cursor:pointer;border:1px solid}
.dvo-btn:disabled{opacity:.45;cursor:not-allowed}
.dvo-dev{background:#fff;color:${T.red};border-color:${T.red}}
.dvo-dev:hover:not(:disabled){background:#fef2f2}
.dvo-ok{background:${T.red};color:#fff;border-color:${T.red}}
.dvo-cancel{background:#fff;color:${T.muted};border-color:${T.border}}
.dvo textarea{width:100%;min-height:54px;border:1px solid ${T.border};border-radius:6px;padding:6px 8px;font-family:inherit;font-size:13px;resize:vertical}
.dvo-tag{font-size:11px;font-weight:600;border-radius:999px;padding:2px 10px}
.dvo-msg{font-size:12px}
.dvo-mapa{background:#fff;color:${T.navy};border-color:${T.border}}
.dvo-mapa:hover:not(:disabled){border-color:${T.navy}}
`

const Widget = (props: AllWidgetProps<any>) => {
  const uds = (props.useDataSources as any) || []
  const dss = React.useRef<Array<DataSource | null>>([])
  const [reg, setReg] = React.useState<any>(null)
  const [abrindo, setAbrindo] = React.useState(false)
  const [motivo, setMotivo] = React.useState('')
  const [salvando, setSalvando] = React.useState(false)
  const [msg, setMsg] = React.useState<[string, string] | null>(null)
  const [, forcar] = React.useState(0)

  const pedido = React.useRef(0)
  const lerSelecao = React.useCallback(() => {
    let id: any = null
    for (const ds of dss.current) {
      const ids = ds?.getSelectedRecordIds?.() || []
      if (ids.length) { id = ids[0]; break }
    }
    const n = ++pedido.current
    if (id === null || !dss.current[0]) { setReg(null); return }
    // o registro selecionado só traz os campos que a lista carregou: busca o vazamento completo
    ;(dss.current[0] as any).queryById(id)
      .then((r: any) => { if (n === pedido.current) setReg(r ? r.getData() : null) })
      .catch(() => { if (n === pedido.current) setReg(null) })
  }, [])

  const main: any = dss.current[0]
  const campos = Object.keys(main?.getSchema?.()?.fields || {})
  const faltando = ['status_os', 'motivo_devolucao'].filter(c => !campos.includes(c))
  const oidCampo = main?.getLayerDefinition?.()?.objectIdField || 'objectid'
  const jaDevolvido = reg && String(reg.status_os || '').toLowerCase() === 'devolvida'

  const abrirMapa = async () => {
    if (!reg) return
    const janela = window.open('', '_blank')
    try {
      const url = String(main.url).replace(/\/+$/, '')
      const r = await rest(`${url}/query`, { where: `${oidCampo} = ${Number(reg[oidCampo] ?? reg.objectid)}`, returnGeometry: 'true', outSR: 4326, outFields: oidCampo })
      const g = r.features?.[0]?.geometry
      if (!g || g.x === undefined) throw new Error('sem localização')
      const dest = `https://www.google.com/maps/search/?api=1&query=${g.y.toFixed(6)},${g.x.toFixed(6)}`
      if (janela) janela.location.href = dest; else window.location.href = dest
    } catch (e) {
      janela?.close(); setMsg(['Este vazamento não tem localização no mapa.', T.amber])
    }
  }

  const devolver = async () => {
    if (!reg || motivo.trim().length < 5) return
    setSalvando(true); setMsg(null)
    try {
      const url = String(main.url).replace(/\/+$/, '')
      const attributes: any = { [oidCampo]: reg[oidCampo] ?? reg.objectid, status_os: 'devolvida', motivo_devolucao: motivo.trim() }
      const r = await rest(`${url}/applyEdits`, { updates: JSON.stringify([{ attributes }]) })
      const res = r.updateResults?.[0]
      if (!res?.success) throw new Error(res?.error?.description || 'o ArcGIS recusou a alteração')
      const id = reg[oidCampo] ?? reg.objectid
      setMsg([`EF.VAZ.${id} devolvido. Ele saiu de Validar e voltou para "Aguardando OS" em Abrir OS.`, T.green])
      setAbrindo(false); setMotivo('')
      dss.current.forEach(d => { try { (d as any)?.clearSelection?.() } catch (e) { /* ok */ } })
      atualizarCamada(main)
      setReg(null)
    } catch (e) {
      setMsg([`Não foi possível devolver: ${(e as any)?.message || e}`, T.red])
    } finally { setSalvando(false) }
  }

  if (!uds.length) return <div className='dvo'><style>{CSS}</style>Configure a camada OCORRÊNCIAS.</div>

  return (
    <div className='jimu-widget dvo'>
      <style>{CSS}</style>
      {uds.map((u: any, i: number) => (
        <DataSourceComponent key={i} useDataSource={u} widgetId={props.id}
          onDataSourceCreated={(ds) => { dss.current[i] = ds; forcar(x => x + 1); lerSelecao() }}
          onSelectionChange={() => { setAbrindo(false); lerSelecao() }} />
      ))}
      {faltando.length > 0 && main
        ? <div className='dvo-msg' style={{ color: T.amber, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span>Esta página precisa dos campos <b>{faltando.join(' e ')}</b> na camada OCORRÊNCIAS, que ainda não foram criados. Sem eles, as listas ficam vazias.</span>
            <BotaoCriarCampos layerUrl={String(main.url || '')} />
          </div>
        : <>
          <div className='dvo-linha'>
            <div className='dvo-info'>
              {reg
                ? <><b>EF.VAZ.{reg[oidCampo] ?? reg.objectid}</b>{!vazio(reg.num_os) && <> · OS {reg.num_os}</>}{!vazio(reg.endereco_vaz) && <> · {reg.endereco_vaz}</>} · {dataBR(reg.data_rel_v)}</>
                : 'Selecione um vazamento na lista ou no mapa para devolvê-lo para nova OS.'}
            </div>
            {jaDevolvido && <span className='dvo-tag' style={{ color: T.red, background: '#fef2f2' }}>Já devolvido</span>}
            {reg && !abrindo && <button type='button' className='dvo-btn dvo-mapa' onClick={abrirMapa} title='Abre a localização no Google Maps (rota até o local)'>📍 Abrir no mapa</button>}
            {!abrindo && <button type='button' className='dvo-btn dvo-dev' disabled={!reg || jaDevolvido || salvando} onClick={() => { setAbrindo(true); setMsg(null) }}>↩ Devolver para nova OS</button>}
          </div>
          {abrindo && reg && (
            <>
              <textarea autoFocus placeholder='Motivo da devolução (obrigatório). Ex.: OS aberta para o endereço errado; vazamento não localizado no local indicado…' value={motivo} onChange={e => setMotivo(e.target.value)} />
              <div className='dvo-linha'>
                <span className='dvo-info'>O vazamento volta para "Aguardando OS" em Abrir OS para receber uma nova OS.</span>
                <button type='button' className='dvo-btn dvo-cancel' onClick={() => { setAbrindo(false); setMotivo('') }} disabled={salvando}>Cancelar</button>
                <button type='button' className='dvo-btn dvo-ok' onClick={devolver} disabled={salvando || motivo.trim().length < 5}>{salvando ? 'Devolvendo…' : 'Confirmar devolução'}</button>
              </div>
            </>
          )}
          {msg && <div className='dvo-msg' style={{ color: msg[1] }}>{msg[0]}</div>}
        </>}
    </div>
  )
}

export default Widget
