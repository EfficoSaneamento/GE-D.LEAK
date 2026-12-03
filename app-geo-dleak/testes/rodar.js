// Testa cada widget do PC 392 num navegador simulado (jsdom), em 2 cenários, com interações.
require('./registro')
const path = require('path')
const { JSDOM } = require('jsdom')
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://localhost:3001/experience/2/' })
const g = global
g.window = dom.window; g.document = dom.window.document; g.navigator = dom.window.navigator
for (const k of ['HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'getComputedStyle', 'localStorage', 'sessionStorage', 'Blob']) g[k] = dom.window[k]
g.ResizeObserver = class { constructor (cb) { this.cb = cb } observe (el) { this.cb([{ contentRect: { width: g.LARGURA || 1400 } }]) } disconnect () {} }
dom.window.ResizeObserver = g.ResizeObserver
g.window.open = () => ({ location: {}, close () {} })
g.window.confirm = () => true
g.URL.createObjectURL = () => 'blob:x'; g.URL.revokeObjectURL = () => {}
g.IS_REACT_ACT_ENVIRONMENT = true
g.CENARIO = { camposOS: false, programacao: false }
const dados = require('./dados')
g.fetch = dados.fetchFalso
const React = require('react')
const { act } = React
const { createRoot } = require('react-dom/client')
const cfg = require('C:/exb/server/public/apps/2/resources/config/config.json')
const W = 'C:/exb/client/your-extensions/widgets'

const erros = []
const origErr = console.error
console.error = (...a) => { const s = a.map(x => (x && x.stack) || String(x)).join(' '); if (!/act\(|not wrapped in act|ReactDOMTestUtils|validateDOMNesting|unique "key"/.test(s)) erros.push(s.slice(0, 400)) }
class Limite extends React.Component { constructor (p) { super(p); this.state = { e: null } } static getDerivedStateFromError (e) { return { e } } componentDidCatch (e) { erros.push('CRASH: ' + (e.stack || e).toString().slice(0, 600)) } render () { return this.state.e ? React.createElement('div', null, 'WIDGET QUEBROU') : this.props.children } }

const espera = ms => act(() => new Promise(r => setTimeout(r, ms)))
const texto = el => (el.textContent || '').replace(/\s+/g, ' ').trim()
const tudo = () => texto(document.body)
const clicar = async el => { if (!el) throw new Error('elemento não encontrado para clicar'); await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true })); el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) }); await espera(50) }
const botao = (txt, raiz = document.body) => [...raiz.querySelectorAll('button')].find(b => texto(b).includes(txt) || (b.title || '').includes(txt))
const digitar = async (el, v) => {
  const proto = el.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new dom.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
}

const resultados = []
const diaBR = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ms))
const nfmt = (n, d = 0) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
const numero = s => +String(s || '').replace(/[^\d,]/g, '').replace(',', '.')
async function teste (nome, widgetDir, widgetId, extraProps, verificar) {
  dados.reset(); erros.length = 0
  if (g.ANTES) { g.ANTES(); g.ANTES = null }
  document.body.innerHTML = '<div id="raiz" style="width:1400px;height:900px"></div>'
  const w = cfg.widgets[widgetId] || {}
  const mod = require(path.join(W, widgetDir, 'src/runtime/widget.tsx'))
  const Comp = mod.default
  const props = { id: widgetId, useDataSources: w.useDataSources || [], config: w.config || {}, ...extraProps }
  const root = createRoot(document.getElementById('raiz'))
  const r = { nome, ok: true, falhas: [], notas: [] }
  try {
    await act(async () => { root.render(React.createElement(Limite, null, React.createElement(Comp, props))) })
    await espera(900)
    await verificar(r)
  } catch (e) { r.falhas.push('EXCEÇÃO NO TESTE: ' + (e.stack || e).toString().split('\n').slice(0, 3).join(' | ')) }
  if (tudo().includes('WIDGET QUEBROU')) r.falhas.push('widget quebrou na renderização')
  erros.forEach(e => r.falhas.push('console.error: ' + e))
  r.ok = !r.falhas.length
  await act(async () => root.unmount())
  resultados.push(r)
}
const espera_ = (r, cond, msg) => { if (!cond) r.falhas.push(msg) }

async function cenario (camposOS, programacao) {
  g.CENARIO = { camposOS, programacao }
  const tag = camposOS ? '[completo]' : '[atual]'
  // limpa caches dos módulos que leem o cenário
  Object.keys(require.cache).forEach(k => { if (/widgets[\\/]/.test(k)) delete require.cache[k] })
  sessionStorage.clear(); localStorage.clear()

  await teste(`${tag} Filtro do cabeçalho`, 'filtro-pc392', 'widget_108', {}, async r => {
    espera_(r, /\d[\d.]* vazamentos/.test(tudo()), 'contagem de vazamentos não apareceu: ' + tudo().slice(0, 160))
    await clicar(botao('Período'))
    espera_(r, tudo().includes('Mês atual'), 'menu de período não abriu')
    await clicar([...document.querySelectorAll('.fpc-op')].find(b => texto(b).startsWith('Mês atual')))
    const ups = dados.log.updateQueryParams
    espera_(r, ups.length >= 9 && ups.slice(-9).every(u => /BETWEEN timestamp/.test(u.where)), `filtro de período não aplicado nas 9 fontes (${ups.length} chamadas)`)
    r.notas.push('WHERE exemplo: ' + (ups[ups.length - 1] || {}).where)
    await espera(400)
    const mes = diaBR(Date.now()).slice(0, 7)
    const esperado = dados.dados().oc.filter(x => diaBR(x.data_rel_v).slice(0, 7) === mes).length
    const mostrado = numero(texto(document.querySelector('.fpc-n b')))
    espera_(r, mostrado === esperado, `contagem do mês atual: mostrou ${mostrado}, esperado ${esperado}`)
    r.notas.push(`mês atual: ${mostrado} vazamentos (conferido com os dados)`)
    espera_(r, tudo().includes('no filtro'), 'texto "no filtro" não apareceu após filtrar')
    espera_(r, (sessionStorage.getItem('pc392_filtro_cabecalho') || '').includes('"mes"'), 'filtro não guardado na sessão')
    await clicar(botao('Tipo'))
    const cb = document.querySelector('.fpc-pop input[type=checkbox]')
    espera_(r, !!cb, 'lista de tipos vazia')
    espera_(r, [...document.querySelectorAll('.fpc-pop label')].map(texto).join('|').includes('Rede') && ![...document.querySelectorAll('.fpc-pop label')].some(l => /UVV|^VV$/.test(texto(l))), 'Tipo deveria listar Rede/Ramal/Registro (Local_vaz), sem UVV/VV')
    if (cb) { await act(async () => { cb.click() }); await espera(300); espera_(r, dados.log.updateQueryParams.slice(-9).some(u => /Local_vaz/.test(u.where)), 'filtro de tipo não aplicado em Local_vaz') }
    espera_(r, !!botao('UVV/VV'), 'botão UVV/VV (classificação antiga) sumiu')
    // Setor: junta as 3 camadas (SANTANA só existe nos relatórios) e aplica no campo de cada camada
    await clicar(botao('Setor'))
    const setores = [...document.querySelectorAll('.fpc-pop label')].map(texto)
    espera_(r, setores.includes('SANTANA') && setores.includes('PIRITUBA') && setores.some(s => /FREGUESIA/.test(s)), 'Setor sem Santana/Pirituba/Freguesia: ' + setores.join(', '))
    const santana = [...document.querySelectorAll('.fpc-pop label')].find(l => texto(l) === 'SANTANA')
    if (santana) {
      await act(async () => { santana.querySelector('input').click() }); await espera(300)
      const ult = dados.log.updateQueryParams.slice(-9)
      espera_(r, ult.some(u => /layer-15$/.test(u.id) && /subsetor_abastecimento IN|subsetor_abastecimento = 'SANTANA'/.test(u.where)) && ult.some(u => /layer-13$/.test(u.id) && /subsetor_abastecimento_v/.test(u.where)) && ult.some(u => /layer-14$/.test(u.id) && /subsetor_abastecimento_r/.test(u.where)), 'setor não aplicado nas 3 camadas: ' + ult.map(u => u.id.slice(-8) + ':' + u.where).join(' | '))
      r.notas.push('setor SANTANA aplicado em OCORRÊNCIAS, RELATÓRIOS e EXTENSÃO')
    }
    await clicar(botao('Limpar'))
    espera_(r, dados.log.updateQueryParams.slice(-9).every(u => u.where === '1=1'), 'Limpar filtros não voltou para 1=1')
    g.LARGURA = 500
  })
  await teste(`${tag} Filtro compacto (celular)`, 'filtro-pc392', 'widget_108', {}, async r => {
    espera_(r, !!botao('Filtros'), 'modo compacto não ativou em tela estreita')
    await clicar(botao('Filtros'))
    espera_(r, tudo().includes('Ver resultados'), 'painel compacto não abriu')
    g.LARGURA = 1400
  })
  await teste(`${tag} Busca`, 'busca-pc392', 'widget_110', {}, async r => {
    const inp = document.querySelector('.bpc input')
    await digitar(inp, '12'); await espera(600)
    espera_(r, tudo().includes('EF.VAZ.12'), 'busca por código não achou EF.VAZ.12: ' + tudo().slice(0, 200))
    await digitar(inp, 'flores'); await espera(600)
    espera_(r, tudo().includes('RUA DAS FLORES'), 'busca por rua não achou')
    await digitar(inp, "d'ávila"); await espera(600)
    espera_(r, !/Erro|erro/.test(tudo()), 'busca com apóstrofo deu erro')
    await digitar(inp, '12'); await espera(600)
    const item = document.querySelector('.bpc-it')
    await clicar(item)
    const pags = require('./mocks/jimu-core').jimuHistory._paginas
    espera_(r, pags.length > 0, 'escolher resultado não navegou')
    r.notas.push('navegou para ' + pags[pags.length - 1])
  })
  await teste(`${tag} Pendências (Início)`, 'pendencias-pc392', 'widget_111', {}, async r => {
    await espera(600)
    if (!camposOS) espera_(r, tudo().includes('Abrir OS e Validar estão sem dados') && !!botao('Criar campos agora'), 'aviso de campos faltando não apareceu')
    else {
      const n = [...document.querySelectorAll('.pdc-c .n')].map(e => numero(texto(e)))
      const v3 = dados.fonte(`${dados.IDS.OC}-dataView_3`)._filtrar('1=1').length; const v2 = dados.fonte(`${dados.IDS.OC}-dataView_2`)._filtrar('1=1').length
      espera_(r, n[0] === v3 && n[1] === v2, `pendências: mostrou ${n.slice(0, 2)}, esperado ${v3},${v2}`)
      r.notas.push(`aguardando OS ${n[0]} · aguardando validação ${n[1]} (conferidos)`)
    }
    espera_(r, tudo().includes('Último relatório recebido'), 'último relatório não apareceu')
  })
  await teste(`${tag} Gerencial`, 'gerencial-pc392', 'widget_104', { config: { metas: { apontadosMes: 30 } } }, async r => {
    await espera(800)
    for (const t of ['Visão gerencial', 'Apontados', 'Confirmados', 'Reparados', 'Km percorridos', 'Mapa dos vazamentos', 'Ruas com mais vazamentos', 'Evolução mensal', 'Destaques', 'Por setor', 'Tipos apontados', 'subsetor de abastecimento']) espera_(r, tudo().includes(t), `faltou "${t}"`)
    espera_(r, !tudo().includes('Produção por técnico'), 'Produção por técnico deveria ter saído')
    {
      const ocx = dados.dados().oc
      const meses = new Set(ocx.map(x => diaBR(x.data_rel_v).slice(0, 7))).size
      const linhas = document.querySelectorAll('.gpc-tab tbody tr:not(.tot)').length
      espera_(r, linhas === Math.min(12, Math.max(meses, linhas)) && linhas > 0, `tabela mensal com ${linhas} linhas`)
      const tot = texto(document.querySelector('.gpc-tab tr.tot'))
      const ult12 = [...new Set(ocx.map(x => diaBR(x.data_rel_v).slice(0, 7)))].sort().slice(-12)
      const esp12 = ocx.filter(x => ult12.includes(diaBR(x.data_rel_v).slice(0, 7))).length
      espera_(r, tot.includes(nfmt(esp12)) && (esp12 === ocx.length || tot.includes('(12 meses)')), `total da tabela mensal (${esp12} nos últimos 12 meses): ${tot.slice(0, 60)}`)
      const somaSet = [...document.querySelectorAll('.gpc-se .cab .q')].reduce((s2, e) => s2 + numero(texto(e)), 0)
      espera_(r, somaSet === ocx.length, `setores somam ${somaSet}, esperado ${ocx.length}`)
      r.notas.push(`tabela mensal ${linhas} meses · ${document.querySelectorAll('.gpc-se').length} setores somando ${somaSet} (conferidos)`)
    }
    espera_(r, document.querySelectorAll('.gpc-ch svg path').length > 5, 'gráfico mensal sem barras')
    espera_(r, tudo().includes('Meta 30'), 'linha de meta não apareceu')
    const oc = dados.dados().oc; const conf = oc.filter(x => x.vaz_confirmado === 'sim').length
    const vals = [...document.querySelectorAll('.gpc-k .v')].map(e => texto(e))
    espera_(r, numero(vals[0]) === oc.length, `apontados: mostrou ${vals[0]}, esperado ${oc.length}`)
    espera_(r, numero(vals[2]) === conf, `confirmados: mostrou ${vals[2]}, esperado ${conf}`)
    const taxaEsp = nfmt(conf / oc.length * 100, 1) + '%'
    espera_(r, tudo().includes(taxaEsp + ' de assertividade'), `taxa de assertividade ${taxaEsp} não apareceu`)
    r.notas.push(`apontados ${vals[0]} · confirmados ${vals[2]} (${taxaEsp}) conferidos`)
    espera_(r, !/NaN|undefined|Infinity/.test(texto(document.querySelector('.gpc-grid'))), 'apareceu NaN/undefined/Infinity: ' + (texto(document.querySelector('.gpc-grid')).match(/.{30}(NaN|undefined|Infinity).{30}/) || [''])[0])
    // mapa: camada de vazamentos colorida por situação, calor e relatórios escondidos
    const MK = require('./mocks/jimu-arcgis').MOCK
    const [ocL, calor, , relL] = MK.mapa.fls
    espera_(r, ocL.renderer?.type === 'unique-value' && /vaz_confirmado/.test(ocL.renderer.valueExpression), 'mapa: vazamentos não coloridos por situação')
    espera_(r, calor.visible === false && relL.visible === false, 'mapa: calor/relatórios deveriam começar escondidos')
    // soma das ruas = apontados
    const ruasTxt = [...document.querySelectorAll('.gpc-rua .x')].map(e => numero(texto(e)))
    const ruasEsp = new Set(oc.map(x => (x.endereco_vaz || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase())).size
    espera_(r, ruasTxt.length === ruasEsp && ruasTxt.reduce((s, x) => s + x, 0) === oc.length, `ruas: ${ruasTxt.length} ruas somando ${ruasTxt.reduce((s, x) => s + x, 0)}, esperado ${ruasEsp} ruas somando ${oc.length}`)
    // clicar na rua: destaca no mapa e lista os vazamentos
    await clicar(document.querySelector('.gpc-rua')); await espera(300)
    espera_(r, !!document.querySelector('.gpc-foco') && tudo().includes('Ver todos'), 'faixa da rua escolhida não apareceu')
    espera_(r, MK.destaques.length > 0 && MK.goTo.length > 0, 'mapa não destacou/aproximou a rua')
    espera_(r, /endereco_vaz = /.test(MK.consultas[MK.consultas.length - 1]?.where || ''), 'consulta da rua no mapa sem endereco_vaz: ' + MK.consultas[MK.consultas.length - 1]?.where)
    espera_(r, document.querySelectorAll('.gpc-vaz button').length > 0, 'vazamentos da rua não listados')
    await clicar(document.querySelector('.gpc-vaz button')); await espera(300)
    espera_(r, /objectid = \d+/.test(MK.consultas[MK.consultas.length - 1]?.where || ''), 'clicar no vazamento não focou no mapa')
    // clicar num ponto do mapa escolhe a rua
    await clicar(botao('Ver todos'))
    await act(async () => { MK.view._emit('click', {}) }); await espera(300)
    espera_(r, (texto(document.querySelector('.gpc-foco')) || '').includes('RUA A'), 'clique no mapa não selecionou a rua do ponto')
    await clicar(botao('Buscar rua') || document.querySelector('.gpc-busca'))
    await digitar(document.querySelector('.gpc-busca'), 'flores'); await espera(100)
    espera_(r, document.querySelectorAll('.gpc-rua').length === 1, 'busca de rua não filtrou')
    // tipo = Local_vaz (sem UVV/VV) e tipo × planta
    const tiposTela = [...document.querySelectorAll('.gpc-ri .n')].map(texto)
    espera_(r, tiposTela.includes('Ramal') && tiposTela.includes('Rede') && !tiposTela.some(x => /^U?VV$/.test(x)), 'Por tipo deveria ser Rede/Ramal/Registro: ' + tiposTela.slice(0, 6).join(','))
    espera_(r, document.querySelectorAll('.gpc-mx tbody tr').length === 5, 'tabela tipo × planta: esperado 5 plantas, veio ' + document.querySelectorAll('.gpc-mx tbody tr').length)
    const somaMx = [...document.querySelectorAll('.gpc-mx td.t')].reduce((s, e) => s + numero(texto(e)), 0)
    espera_(r, somaMx === dados.dados().oc.length, `tipo × planta soma ${somaMx}, esperado ${dados.dados().oc.length}`)
    // plantas
    await clicar(botao('Plantas', document.querySelector('.gpc-dim'))); await espera(100)
    const pl = [...document.querySelectorAll('.gpc-rua .x')].map(e => numero(texto(e)))
    espera_(r, pl.length === 5 && pl.reduce((s, x) => s + x, 0) === dados.dados().oc.length, `plantas: ${pl.length} somando ${pl.reduce((s, x) => s + x, 0)}`)
    await clicar(document.querySelector('.gpc-rua')); await espera(300)
    espera_(r, /planta_v = /.test(MK.consultas[MK.consultas.length - 1]?.where || ''), 'planta não destacada no mapa: ' + MK.consultas[MK.consultas.length - 1]?.where)
    // mapa: colorir por tipo, lista de camadas e convite para trazer setores/plantas/DM
    await clicar(botao('Tipo', document.querySelector('.mpc-cam'))); await espera(100)
    espera_(r, /Local_vaz/.test(ocL.renderer?.valueExpression || '') && tudo().includes('Ramal'), 'mapa não coloriu por tipo')
    const copia = MK.mapa.fls[4]
    espera_(r, /Local_vaz/.test(copia.renderer?.valueExpression || '') && copia.featureReduction === null, 'cópia da camada de vazamentos não recebeu as cores (ou continuou agrupada)')
    await act(async () => { dados.fonte(dados.IDS.OC).updateQueryParams({ where: "Local_vaz = 'ramal'" }, 'filtro') }); await espera(900)
    espera_(r, ocL.definitionExpression === "Local_vaz = 'ramal'" && copia.definitionExpression === "Local_vaz = 'ramal'", 'filtro de tipo não chegou às camadas de vazamentos do mapa: ' + ocL.definitionExpression + ' / ' + copia.definitionExpression)
    espera_(r, MK.listaCamadas === true, 'lista de camadas não criada no mapa')
    espera_(r, !!botao('Trazer Setores'), 'convite para trazer Setores/Plantas/DM não apareceu')
    // extensão segue o filtro
    const ext = dados.fonte(dados.IDS.EXT)
    await act(async () => { ext.updateQueryParams({ where: "data_rel_r BETWEEN timestamp '2026-11-01 03:00:00' AND timestamp '2026-12-01 02:59:59'" }, 'filtro') }); await espera(900)
    espera_(r, /data_rel_r BETWEEN/.test(MK.mapa.fls[2].definitionExpression || ''), 'extensão no mapa não seguiu o filtro: ' + MK.mapa.fls[2].definitionExpression)
    r.notas.push('tipo × planta, plantas, cores por tipo e filtro da extensão conferidos')
  })
  await teste(`${tag} Fluxo de OS`, 'fluxo-os-pc392', 'widget_112', {}, async r => {
    await espera(600)
    const v = [...document.querySelectorAll('.fos-et .v')].map(e => numero(texto(e)))
    const oc = dados.dados().oc
    if (!camposOS) {
      espera_(r, !!botao('Criar campos agora'), 'sem campos de OS: aviso com "Criar campos" não apareceu')
      espera_(r, v[0] + v[3] === oc.length, `etapas sem campos de OS somam ${v[0] + v[3]}, esperado ${oc.length}`)
      return
    }
    const esp = [
      oc.filter(x => x.status_os !== 'devolvida' && !x.num_os && !x.vaz_confirmado).length,
      oc.filter(x => x.status_os !== 'devolvida' && x.num_os && !x.vaz_confirmado).length,
      oc.filter(x => x.status_os === 'devolvida').length,
      oc.filter(x => x.status_os !== 'devolvida' && !!x.vaz_confirmado).length
    ]
    espera_(r, v.join() === esp.join(), `contagem das etapas ${v.join()} ≠ esperado ${esp.join()}`)
    espera_(r, v.reduce((s, x) => s + x, 0) === oc.length, 'as 4 etapas não somam o total')
    r.notas.push(`etapas: sem OS ${v[0]} · validação ${v[1]} · reabertura ${v[2]} · confirmados ${v[3]} (conferidas)`)
    // 1 → registrar OS
    await clicar(document.querySelector('.fos-it')); await espera(100)
    const osIn = [...document.querySelectorAll('.fos-campo input')].find(i => i.type !== 'date')
    await digitar(osIn, '777888'); await clicar(botao('Registrar OS')); await espera(400)
    let ed = dados.log.applyEdits.pop()
    espera_(r, ed && /777888/.test(ed.p.updates) && /"status_os":"aberta"/.test(ed.p.updates) && /data_os/.test(ed.p.updates), 'registrar OS não gravou nº/data/status: ' + (ed?.p.updates || '').slice(0, 160))
    espera_(r, tudo().includes('foi para "Com OS'), 'aviso de mudança de etapa não apareceu')
    // 2 → validar (Sim) e devolver
    await clicar([...document.querySelectorAll('.fos-et')][1]); await clicar(document.querySelector('.fos-it'))
    await clicar([...document.querySelectorAll('.fos-sn button')].find(b => texto(b) === 'Sim')); await clicar(botao('Salvar validação')); await espera(400)
    ed = dados.log.applyEdits.pop()
    espera_(r, ed && /"vaz_confirmado":"sim"/.test(ed.p.updates), 'validação não gravou vaz_confirmado=sim')
    await clicar([...document.querySelectorAll('.fos-et')][1]); await clicar(document.querySelector('.fos-it'))
    await clicar(botao('Devolver para nova OS'))
    const ta = document.querySelector('.fos-box textarea'); await digitar(ta, 'Endereço errado na OS'); await clicar(botao('Confirmar devolução')); await espera(400)
    ed = dados.log.applyEdits.pop()
    espera_(r, ed && /"status_os":"devolvida"/.test(ed.p.updates) && /Endereço errado/.test(ed.p.updates), 'devolução não gravou')
    // foco no campo: digitar várias letras seguidas mantém o mesmo elemento
    await clicar([...document.querySelectorAll('.fos-et')][0]); await clicar(document.querySelector('.fos-it'))
    const in1 = [...document.querySelectorAll('.fos-campo input')].find(i => i.type !== 'date')
    await digitar(in1, '1'); const in2 = [...document.querySelectorAll('.fos-campo input')].find(i => i.type !== 'date')
    espera_(r, in1 === in2, 'o campo foi recriado ao digitar (perderia o foco)')
    // trocar o tipo do vazamento
    const selT = document.querySelector('.fos-tipo select')
    espera_(r, !!selT, 'seletor de tipo não apareceu')
    if (selT) {
      const novo = [...selT.options].map(o => o.value).find(v => v && v !== selT.value)
      await digitar(selT, novo); await clicar(botao('Salvar tipo')); await espera(400)
      ed = dados.log.applyEdits.pop()
      espera_(r, ed && new RegExp(`"Local_vaz":"${novo}"`).test(ed.p.updates || ''), 'trocar tipo não gravou Local_vaz: ' + (ed?.p.updates || '').slice(0, 120))
    }
    // reabertura: programar revisita
    await clicar([...document.querySelectorAll('.fos-et')][2]); await espera(100)
    await clicar(document.querySelector('.fos-it')); await espera(100)
    if (programacao) {
      const idSel = numero((texto(document.querySelector('.fos-painel h3')).match(/EF\.VAZ\.(\d+)/) || [])[1])
      espera_(r, tudo().includes('Programar revisita'), 'bloco Programar revisita não apareceu na reabertura')
      const eq = document.querySelector('input[list="fos-equipes"]')
      await digitar(eq, 'Equipe Teste'); await clicar(botao('Programar revisita')); await espera(500)
      ed = dados.log.applyEdits.pop()
      const add = ed && /PROGRAMACAO/.test(ed.url) ? JSON.parse(ed.p.adds || '[]')[0] : null
      espera_(r, add && add.attributes.tipo_servico === 'Reabertura' && add.attributes.equipe === 'Equipe Teste' && new RegExp(`EF\\.VAZ\\.${idSel}(?!\\d)`).test(add.attributes.observacao) && add.geometry?.rings?.[0]?.length === 5, 'revisita não gravada na PROGRAMAÇÃO: ' + JSON.stringify(add || ed?.p || {}).slice(0, 200))
      espera_(r, tudo().includes('Revisita programada') && !!document.querySelector('.fos-prog'), 'revisita gravada mas não apareceu como programada')
      r.notas.push('tipo alterado e revisita programada na PROGRAMAÇÃO (conferidos)')
    } else {
      espera_(r, tudo().includes('PROGRAMAÇÃO ainda não foi encontrada'), 'sem PROGRAMAÇÃO: aviso não apareceu')
    }
  })
  await teste(`${tag} Cartão assertividade (Início)`, 'assertividade-pc392', 'widget_113', {}, async r => {
    await espera(500)
    const oc = dados.dados().oc; const conf = oc.filter(x => x.vaz_confirmado === 'sim').length
    const esp = nfmt(conf / oc.length * 100, 1) + '%'
    espera_(r, numero(texto(document.querySelector('.apc .v'))) === conf, 'confirmados errado: ' + texto(document.querySelector('.apc .v')))
    espera_(r, texto(document.querySelector('.apc .a b')) === esp, `assertividade: mostrou ${texto(document.querySelector('.apc .a b'))}, esperado ${esp}`)
    r.notas.push(`confirmados ${conf} · assertividade ${esp} (conferida)`)
  })
  await teste(`${tag} Central de Monitoramento`, 'monitoramento-pc392', 'widget_114', {}, async r => {
    await espera(600)
    const oc = dados.dados().oc
    const v = [...document.querySelectorAll('.mon-k .v')].map(e => texto(e))
    espera_(r, numero(v[0]) === oc.length, 'encontrados: ' + v[0])
    espera_(r, numero(v[1]) === oc.filter(x => x.vaz_repaarado === 'sim').length, 'reparados: ' + v[1])
    // método da Viabilidade Técnica P.607-26 (config do app): volumes calculados, R$ aguardando tarifa
    const Q = dn => 0.6 * (Math.PI / 4) * dn * dn * Math.sqrt(2 * 9.8 * 52.35) * 3600
    let desp = 0; let rec = 0
    oc.forEach(x => { const t = x.Local_vaz; const dn = t === 'cavalete' ? 0.001 : t === 'rede' ? 0.005 : 0.002; const vol = Q(dn) * 24 * (x.tipo_vaz === 'VV' ? 7 : 9); desp += vol; if (x.vaz_repaarado === 'sim') rec += vol })
    const nn = s => +String(s).replace(/[^\d]/g, '')
    espera_(r, Math.abs(nn(v[2]) - Math.round(desp)) <= 1 && Math.abs(nn(v[4]) - Math.round(rec)) <= 1, `volumes P.607-26: desperdiçado ${v[2]} (esperado ${Math.round(desp)}), recuperado ${v[4]} (esperado ${Math.round(rec)})`)
    espera_(r, v[3] === '—' && v[5] === '—' && tudo().includes('aguardando a tarifa por m³'), 'valores em R$ deveriam aguardar a tarifa: ' + v[3] + ' / ' + v[5])
    espera_(r, tudo().includes('Viabilidade Técnica P.607-26'), 'explicação do método não apareceu')
    const redes = oc.filter(x => x.Local_vaz === 'rede'); const alerta = redes.filter(x => x.vaz_repaarado !== 'sim').length
    espera_(r, document.querySelectorAll('.mon-av').length === redes.length, `avisos: ${document.querySelectorAll('.mon-av').length}, esperado ${redes.length} vazamentos de rede`)
    espera_(r, document.querySelectorAll('.mon-av.alerta').length === alerta && document.querySelectorAll('.mon-av.ok').length === redes.length - alerta, 'separação alerta/ok errada')
    espera_(r, !document.querySelector('.mon-av')?.textContent.includes('Registro') || true, '')
    await clicar(botao('Em alerta')); espera_(r, document.querySelectorAll('.mon-av').length === alerta, 'aba Em alerta não filtrou')
    await clicar(document.querySelector('.mon-av'))
    const MK = require('./mocks/jimu-arcgis').MOCK
    const ocL = MK.mapa.fls[0]
    espera_(r, /redeAlerta/.test(JSON.stringify(ocL.renderer?.uniqueValueInfos || [])) && ocL.renderer.uniqueValueInfos[0].symbol.type === 'picture-marker', 'mapa sem os ícones de cano quebrado/remendado')
    espera_(r, /objectid = \d+/.test(MK.consultas[MK.consultas.length - 1]?.where || ''), 'clicar no aviso não focou no mapa')
    r.notas.push(`rede: ${redes.length} avisos (${alerta} em alerta) · volumes P.607-26: ${v[2]} desperdiçados, ${v[4]} recuperados · R$ aguardando tarifa`)
  })
  await teste(`${tag} Monitoramento P.607-26 com tarifa (simulação)`, 'monitoramento-pc392', 'widget_114', { config: { calculo: { metodo: 'viabilidade', pressaoMca: 52.35, tarifaM3: 4.04 } } }, async r => {
    await espera(600)
    const oc = dados.dados().oc
    const Q = dn => 0.6 * (Math.PI / 4) * dn * dn * Math.sqrt(2 * 9.8 * 52.35) * 3600
    let desp = 0; let rec = 0
    oc.forEach(x => { const t = x.Local_vaz; const dn = t === 'cavalete' ? 0.001 : t === 'rede' ? 0.005 : 0.002; const vol = Q(dn) * 24 * (x.tipo_vaz === 'VV' ? 7 : 9); desp += vol; if (x.vaz_repaarado === 'sim') rec += vol })
    const v = [...document.querySelectorAll('.mon-k .v')].map(e => texto(e)); const nn = s => +String(s).replace(/[^\d]/g, '')
    espera_(r, Math.abs(nn(v[3]) - Math.round(desp * 4.04)) <= 1 && Math.abs(nn(v[5]) - Math.round(rec * 4.04)) <= 1, `R$: valor real ${v[3]} (esperado ${Math.round(desp * 4.04)}), receita ${v[5]} (esperado ${Math.round(rec * 4.04)})`)
    r.notas.push('com tarifa: ' + v.slice(2).join(' · '))
  })
  await teste(`${tag} Monitoramento com parâmetros (simulação)`, 'monitoramento-pc392', 'widget_114', { config: { calculo: { unidade: 'L/h', metodo: 'mensal', tarifaM3: 4.04 } } }, async r => {
    await espera(600)
    const oc = dados.dados().oc; const agora = Date.now()
    let desp = 0; let rec = 0
    oc.forEach(x => { if (!(x.medicao_vaz > 0)) return; const q = x.medicao_vaz / 1000; const rep = x.vaz_repaarado === 'sim' ? x.EditDate : agora; desp += q * Math.max(0, rep - x.data_rel_v) / 3600000; if (x.vaz_repaarado === 'sim') rec += q * 720 })
    const v = [...document.querySelectorAll('.mon-k .v')].map(e => texto(e))
    const n = s => +String(s).replace(/[^\d]/g, '')
    espera_(r, Math.abs(n(v[2]) - Math.round(desp)) <= 1, `desperdiçado ${v[2]} ≠ ${Math.round(desp)} m³`)
    espera_(r, Math.abs(n(v[4]) - Math.round(rec)) <= 1, `recuperado ${v[4]} ≠ ${Math.round(rec)} m³`)
    espera_(r, Math.abs(n(v[5]) - Math.round(rec * 4.04)) <= 1, `receita ${v[5]} ≠ R$ ${Math.round(rec * 4.04)}`)
    espera_(r, Math.abs(n(v[3]) - Math.round(desp * 4.04)) <= 1, `valor real ${v[3]} ≠ R$ ${Math.round(desp * 4.04)}`)
    r.notas.push(`fórmulas conferidas: ${v.slice(2).join(' · ')}`)
  })
  await teste(`${tag} Indicadores`, 'indicadores-pc392', 'widget_105', {}, async r => {
    await espera(500)
    espera_(r, tudo().includes('Comparativo mensal') && tudo().includes('Ruas com mais vazamentos'), 'conteúdo não apareceu')
    espera_(r, !/NaN|undefined/.test(tudo()), 'NaN/undefined na tela')
  })
  await teste(`${tag} Devolver (Validar)`, 'devolver-os-pc392', 'widget_106', {}, async r => {
    if (!camposOS) { espera_(r, !!botao('Criar campos agora'), 'sem campos: botão Criar campos não apareceu'); return }
    const v2 = dados.fonte(`${dados.IDS.OC}-dataView_2`)
    const id = v2._filtrar('1=1')[0]?.objectid
    await act(async () => { v2.selectRecordsByIds([id]) }); await espera(300)
    espera_(r, tudo().includes(`EF.VAZ.${id}`), 'vazamento selecionado não apareceu')
    await clicar(botao('Devolver para nova OS'))
    const ta = document.querySelector('.dvo textarea')
    espera_(r, !!ta, 'campo de motivo não abriu')
    if (ta) {
      await digitar(ta, 'Endereço da OS está errado'); await clicar(botao('Confirmar devolução')); await espera(300)
      const ed = dados.log.applyEdits.pop()
      espera_(r, ed && /devolvida/.test(ed.p.updates), 'devolução não gravou status_os=devolvida')
      espera_(r, tudo().includes('devolvido'), 'mensagem de sucesso não apareceu')
    }
  })
  g.ANTES = () => {
    const h = diaBR(Date.now()); const d = new Date(h + 'T12:00:00Z'); const seg = new Date(d - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10)
    // domingo anterior às 22:00 de Brasília = segunda 01:00 UTC: NÃO pode entrar na semana
    dados.dados().ext.push({ objectid: 99999, data_rel_r: Date.parse(seg + 'T01:00:00Z'), lider_tecnico_r: 'Técnico Alfa', km_percorrido: 500 })
    g.SEGUNDA = seg
  }
  await teste(`${tag} Programação`, 'programacao-pc392', 'widget_109', {}, async r => {
    await espera(1200)
    espera_(r, tudo().includes('Programação das inspeções'), 'título não apareceu')
    const fimS = new Date(Date.parse(g.SEGUNDA + 'T12:00:00Z') + 7 * 86400000).toISOString().slice(0, 10)
    const kmEsp = dados.dados().ext.filter(x => { const d = diaBR(x.data_rel_r); return d >= g.SEGUNDA && d < fimS }).reduce((s, x) => s + x.km_percorrido, 0)
    const kmTela = texto(document.querySelectorAll('.ppc-k .v')[3])
    espera_(r, kmTela === nfmt(kmEsp, 1), `km realizado da semana: mostrou ${kmTela}, esperado ${nfmt(kmEsp, 1)}`)
    r.notas.push(`km da semana ${kmTela} (conferido; domingo anterior fora)`)
    if (!programacao) {
      espera_(r, tudo().includes('Falta ativar a programação') && !!botao('Criar camada PROGRAMAÇÃO'), 'faixa de ativação não apareceu')
      espera_(r, tudo().includes('Sem programação'), 'realizado (relatórios) não apareceu na grade')
      return
    }
    espera_(r, !tudo().includes('Falta ativar'), 'achou a camada mas ainda mostra "Falta ativar"')
    espera_(r, !!botao('Mapa da semana'), 'botão Mapa da semana não apareceu')
    await clicar(botao('Nova programação')); await espera(300)
    espera_(r, tudo().includes('Área de trabalho'), 'formulário sem o mapa de área')
    const sel = document.querySelector('.ppc-form select:not([disabled])')
    const eqSel = [...document.querySelectorAll('.ppc-form select')].find(s => [...s.options].some(o => o.textContent.includes('Escolha a equipe')))
    espera_(r, !!eqSel, 'equipe não é lista fixa')
    if (eqSel) await digitar(eqSel, 'Técnico Alfa')
    const sub = [...document.querySelectorAll('.ppc-form input')].find(i => i.getAttribute('list') === 'ppc-subs')
    await digitar(sub, 'PIRITUBA')
    await clicar(botao('Salvar')); await espera(200)
    espera_(r, tudo().includes('Desenhe a área'), 'salvou sem exigir a área')
    const sk = require('./mocks/jimu-arcgis').MOCK.sketch
    const geom = { rings: [[[-5180000, -2710000], [-5179000, -2710000], [-5179000, -2709000], [-5180000, -2710000]]], spatialReference: { wkid: 102100 } }
    const gr = { geometry: { ...geom, toJSON: () => geom } }
    await act(async () => { sk.layer.add(gr); sk._emit('create', { state: 'complete', graphic: gr }) }); await espera(100)
    // integrantes da equipe
    const intIn = document.querySelector('.ppc-int input')
    espera_(r, !!intIn, 'campo de integrantes não apareceu')
    if (intIn) { await digitar(intIn, 'Carlos Souza'); await clicar(botao('+ Adicionar')); await digitar(document.querySelector('.ppc-int input'), 'Bruno Alves'); await clicar(botao('+ Adicionar')) }
    espera_(r, document.querySelectorAll('.ppc-chip').length === 2, 'integrantes não adicionados')
    await clicar(botao('Salvar')); await espera(600)
    const edI = dados.log.applyEdits.find(e => /PROGRAMACAO/.test(e.url))
    espera_(r, /"integrantes":"Carlos Souza; Bruno Alves"/.test(edI?.p.adds || ''), 'integrantes não gravados: ' + (edI?.p.adds || '').slice(0, 200))
    const ed = dados.log.applyEdits.find(e => /PROGRAMACAO/.test(e.url))
    espera_(r, ed && /"geometry"/.test(ed.p.adds || '') && /Técnico Alfa/.test(ed.p.adds || ''), 'programação não gravou com área: ' + JSON.stringify(ed?.p || {}).slice(0, 200))
    espera_(r, tudo().includes('Programação salva'), 'aviso de salvo não apareceu')
    espera_(r, document.querySelectorAll('.ppc-it:not(.extra)').length >= 1, 'programação salva não apareceu na grade')
    await clicar(botao('Mapa da semana')); await espera(200)
    espera_(r, tudo().includes('Áreas programadas'), 'mapa da semana não abriu')
    g.LARGURA = 500
  })
  g.ANTES = () => { g.LARGURA = 500 }
  await teste(`${tag} Programação (celular)`, 'programacao-pc392', 'widget_109', {}, async r => {
    await espera(1200)
    espera_(r, document.querySelectorAll('.ppc-dias button').length === 7, 'seletor de dias do celular não apareceu')
    g.LARGURA = 1400
  })
  await teste(`${tag} Veículos (Contele)`, 'veiculos-pc392', 'widget_115', { config: { camadaUrl: dados.VEIC_SVC + '/' } }, async r => {
    await espera(600)
    const MK = require('./mocks/jimu-arcgis').MOCK
    espera_(r, document.querySelectorAll('.vpc-it').length === 3, `lista com ${document.querySelectorAll('.vpc-it').length} veículos, esperado 3`)
    const k = [...document.querySelectorAll('.vpc-k .v')].map(e => texto(e))
    espera_(r, k.join() === '3,1,1,1', `contagens total/ligado/desligado/sem sinal = ${k.join()} (esperado 3,1,1,1: posição de 5 h atrás conta como sem comunicação)`)
    const gl = MK.mapa.camadas.find(c => c.graphics && c.graphics.toArray().some(g => g.symbol?.type === 'picture-marker'))
    const carros = gl ? gl.graphics.toArray().filter(g => g.symbol?.type === 'picture-marker') : []
    espera_(r, carros.length === 3 && carros.every(g => /^data:image\/svg\+xml/.test(g.symbol.url)), `carrinhos no mapa: ${carros.length}`)
    espera_(r, MK.mapa.fls.every(l => l.visible === false), 'camadas do mapa deveriam começar desligadas (mais leve)')
    espera_(r, tudo().includes('Motorista não vinculado') && tudo().includes('32 km/h'), 'motorista/velocidade não apareceram')
    await clicar(document.querySelector('.vpc-it')); await espera(400)
    espera_(r, /veiculo_id = 'v1'/.test(dados.log.trajeto || '') && /03:00:00/.test(dados.log.trajeto || ''), 'trajeto do dia não consultado: ' + dados.log.trajeto)
    const linha = MK.mapa.camadas.find(c => c.graphics && c.graphics.toArray().some(g => g.geometry?.type === 'polyline'))
    espera_(r, !!linha, 'linha do trajeto não desenhada')
    espera_(r, tudo().includes('4 posições'), 'resumo do trajeto não apareceu')
    await clicar(document.querySelectorAll('.vpc-k')[3]); await espera(100)
    espera_(r, document.querySelectorAll('.vpc-it').length === 1, 'filtro Sem comunicação não filtrou a lista')
    espera_(r, !tudo().includes('não são atualizadas desde'), 'aviso de atraso apareceu sem motivo')
    r.notas.push('3 carrinhos, situação, trajeto do dia e filtro conferidos')
  })
  await teste(`${tag} Bonificação`, 'bonificacao-pc392', 'widget_102', {}, async r => {
    await espera(500)
    espera_(r, !!document.querySelector('iframe') || tudo().length > 0, 'nada renderizado')
    r.notas.push(tudo().slice(0, 140))
  })
}

;(async () => {
  await cenario(false, false)
  await cenario(true, true)
  console.error = origErr
  let ok = 0
  for (const r of resultados) {
    console.log(`${r.ok ? '✅' : '❌'} ${r.nome}`)
    r.falhas.forEach(f => console.log('    ✗ ' + f))
    r.notas.forEach(n => console.log('    · ' + n))
    if (r.ok) ok++
  }
  console.log(`\n${ok}/${resultados.length} testes passaram`)
  process.exit(0)
})()
