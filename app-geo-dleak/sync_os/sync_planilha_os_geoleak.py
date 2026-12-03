# -*- coding: utf-8 -*-
"""
SYNC PLANILHA -> GEO D.LEAK (PC 392 - DV EXTREMO NORTE II / SABESP)

Leva a gestão de OS da planilha "Relatório Gerencial - DV Extremo Norte II"
(aba "Vaz. Apontados (VAZAMENTOS IMG)") para a camada ocorrencias_enc, que
alimenta o Fluxo de OS do app.

Chave:  planilha [SEQ VAZ] == camada [objectid]   (no app: EF.VAZ.<objectid>)

ETAPAS (rode uma de cada vez, mudando ETAPA abaixo):
  "simular"  -> SÓ LÊ. Valida a chave, trata duplicidades e gera o relatório
                (RESUMO, MUDANCAS, CONFLITOS, DUPLICIDADES, REINCIDENCIA, SEM_PAR,
                VALIDACAO_CHAVE, CLASSIFICACAO, OS_MULTIPLAS). Nada é gravado.
  "backup"   -> SÓ LÊ. Exporta todos os registros da camada (JSON + CSV) com objectid.
  "piloto"   -> GRAVA só PILOTO_N registros (pede para digitar GRAVAR). Exige backup de hoje.
  "aplicar"  -> GRAVA o restante em lotes (pede para digitar GRAVAR). Exige backup de hoje.
                Relê a camada na hora, registra sucesso/falha por objectid e confere as etapas.
  "desfazer" -> Esvazia de novo SÓ os campos que este script gravou (pelo log), e só onde
                o valor atual ainda é o que o script gravou (não apaga edições feitas depois).

Política: SÓ PREENCHE CAMPO VAZIO. Nada do app é sobrescrito; divergências vão para CONFLITOS.
Etapas do Fluxo de OS = mesma regra do app: devolvida -> REABERTURA; vaz_confirmado -> CONFIRMADOS;
num_os -> COM OS; resto -> SEM OS.

Requer: ArcGIS Pro (arcgis, pandas, openpyxl). Login: GIS("pro"); sem Pro, pede usuário/senha
(getpass). Nenhuma credencial é gravada em arquivo.
"""

import csv
import difflib
import json
import os
import re
import sys
import unicodedata
from collections import defaultdict
import datetime as _dt   # apelido: no ArcGIS Pro, rodando como script, o nome 'datetime' é sobrescrito

import pandas as pd

# =============================== CONFIG =====================================
PLANILHA = r"C:\Users\alvaro.santos\Downloads\Relatório Gerencial - DV Extremo Norte II - Medição 18.xlsx"
ABA = "Vaz. Apontados (VAZAMENTOS IMG)"
URL_CAMADA = ("https://services6.arcgis.com/QJAp6nG4ishOkuMg/arcgis/rest/services/"
              "service_54092af3defc462aa66799c7dd2fb04b_form/FeatureServer/2")

ETAPA = "simular"            # simular | backup | piloto | aplicar | desfazer
DATA_TODAY_DA_PLANILHA = _dt.date(2026, 12, 3)   # dia em que a planilha foi salva (=TODAY() vale isso)
LIMIAR_CHAVE = 0.95          # abaixo disso o script PARA
PILOTO_N = 20
LOTE = 200
PASTA = os.path.dirname(os.path.abspath(__file__))
RELATORIO = os.path.join(PASTA, "relatorio_sync_os.xlsx")
# ============================================================================

CAMPOS = ["objectid", "num_os", "data_os", "status_os", "motivo_devolucao", "vaz_confirmado",
          "local_confirmado", "obs_confimacao", "endereco_vaz", "Num_imovel_vaz", "data_rel_v"]
GRAVAVEIS = ["num_os", "data_os", "status_os", "motivo_devolucao", "vaz_confirmado", "local_confirmado", "obs_confimacao"]
TAM = {"num_os": 30, "status_os": 20, "motivo_devolucao": 500, "obs_confimacao": 255}
CAMPOS_OS = ("num_os", "data_os", "status_os")


# ----------------------------- utilidades -----------------------------------
def vazio(v):
    return v is None or (isinstance(v, float) and pd.isna(v)) or (isinstance(v, str) and not v.strip())


def txt(v):
    return None if vazio(v) else re.sub(r"\s+", " ", str(v)).strip()


PREF = r"^(RUA|R|AVENIDA|AV|TRAVESSA|TV|TRAV|ESTRADA|EST|ESTR|PRACA|PCA|PC|ALAMEDA|AL|VIELA|VL|LARGO|LGO|RODOVIA|ROD|PASSAGEM|PSG|VIA)\b\.?\s*"


def norm_end(s):
    if vazio(s):
        return ""
    s = unicodedata.normalize("NFD", str(s)).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9 ]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    for _ in range(2):
        s = re.sub(PREF, "", s).strip()
    s = re.sub(r"\b(DE|DA|DO|DAS|DOS|E)\b", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_num(s):
    if vazio(s):
        return ""
    m = re.findall(r"\d+", str(s).replace(".0", ""))
    return m[0].lstrip("0") if m else ""


def parecido(a, b):
    a, b = norm_end(a), norm_end(b)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    if a in b or b in a:
        return 0.95
    return difflib.SequenceMatcher(None, a, b).ratio()


def ms_meio_dia_br(d):
    """date -> epoch ms às 12:00 de Brasília (15:00 UTC), igual ao app."""
    return int(_dt.datetime(d.year, d.month, d.day, 15, tzinfo=_dt.timezone.utc).timestamp() * 1000)


def data_de_ms(v):
    if vazio(v):
        return None
    try:
        return _dt.datetime.fromtimestamp(int(float(v)) / 1000, tz=_dt.timezone.utc).date()
    except Exception:
        return None


# ----------------------------- mapeamentos ----------------------------------
RE_OS = re.compile(r"(?<!\d)(\d{10})(?!\d)")


def oss_do_texto(v):
    """Todas as OS (10 dígitos) de uma célula, ignorando as citadas como 'executado anteriormente'."""
    if vazio(v):
        return []
    s = str(v)
    if isinstance(v, float) and v.is_integer():
        s = str(int(v))
    if re.search(r"execut\w*\s+anteriormente", s, re.I):
        return []
    return RE_OS.findall(s)


def os_mais_nova(lista):
    """OS da Sabesp crescem com o tempo (prefixo = ano): a mais nova é a maior."""
    return max(lista, key=int) if lista else None


def local_conf(t):
    if re.search(r"\brg\b|registro", t):
        return "registro_rede"
    if re.search(r"\brede\b|[áa]rea de troc", t):
        return "rede"           # 'Rede + Ramal' conta como rede
    if re.search(r"\bramal\b", t):
        return "ramal"          # 'Ramal + Cav.' conta como ramal
    if re.search(r"\bcav", t):
        return "cavalete"
    return None


def classificar(conf_txt):
    """-> (acao, vaz_confirmado, local_confirmado). acao: confirmado | devolvida | pendente"""
    t = txt(conf_txt)
    if not t:
        return ("pendente", None, None)
    t = t.lower()
    if "sem vazamento" in t or "pesq. duplicada" in t or "esgoto" in t:
        return ("confirmado", "nao", None)
    if ("não executado" in t or "nao executado" in t or "nova verifica" in t
            or "reaberto" in t or "reabrir" in t):
        return ("devolvida", None, None)
    if t.startswith("conf") or "troca de cav" in t or "área de troc" in t or "area de troc" in t:
        return ("confirmado", "sim", local_conf(t))
    return ("pendente", None, None)


def data_valida(v):
    """Data da planilha -> (date|None, motivo_descartada|None)."""
    if vazio(v):
        return None, None
    try:
        d = pd.to_datetime(v, dayfirst=True).date()
    except Exception:
        return None, "não é data"
    if d == DATA_TODAY_DA_PLANILHA:
        return None, "=TODAY() (data em que a planilha foi salva)"
    if d > DATA_TODAY_DA_PLANILHA:
        return None, "data futura"
    return d, None


def etapa(a):
    """Mesma regra do app (Fluxo de OS): devolvida tem prioridade."""
    if str(a.get("status_os") or "").lower() == "devolvida":
        return "3. REABERTURA"
    if not vazio(a.get("vaz_confirmado")):
        return "4. CONFIRMADOS"
    if not vazio(a.get("num_os")):
        return "2. COM OS"
    return "1. SEM OS"


# ----------------------------- login / camada -------------------------------
def conectar():
    from arcgis.gis import GIS
    try:
        gis = GIS("pro")
        if gis.users.me:
            return gis
    except Exception:
        pass
    import getpass
    usuario = input("Usuário ArcGIS Online: ").strip()
    return GIS("https://www.arcgis.com", usuario, getpass.getpass("Senha: "))


def ler_camada(fl):
    fs = fl.query(where="1=1", out_fields=",".join(CAMPOS), return_geometry=False, return_all_records=True)
    return {f.attributes["objectid"]: dict(f.attributes) for f in fs.features}


# ----------------------------- planilha -------------------------------------
def ler_planilha():
    df = pd.read_excel(PLANILHA, sheet_name=ABA, dtype=object)
    df = df[pd.to_numeric(df["SEQ VAZ"], errors="coerce").notna()].copy()
    df["SEQ VAZ"] = df["SEQ VAZ"].astype(int)
    df["_preench"] = df.notna().sum(axis=1)
    df["_tem_data"] = df["Dia"].notna() | df["Data de abertura"].notna()
    # duplicidade 1: SEQ repetido -> fica a linha com data (e mais preenchida)
    rep = df[df["SEQ VAZ"].duplicated(keep=False)].copy()
    df = df.sort_values(["SEQ VAZ", "_tem_data", "_preench"], ascending=[True, False, False]).drop_duplicates("SEQ VAZ", keep="first")
    return df, rep


def montar_alvos(df):
    alvos, oss_multiplas, datas_desc = [], [], []
    for _, r in df.iterrows():
        seq = int(r["SEQ VAZ"])
        lst_reab, lst_orig = oss_do_texto(r.get("Reaberturas")), oss_do_texto(r.get("Numero de OS"))
        os_reab, os_orig = os_mais_nova(lst_reab), os_mais_nova(lst_orig)
        if len(set(lst_reab + lst_orig)) > 1:
            oss_multiplas.append({"seq": seq, "Numero de OS": txt(r.get("Numero de OS")), "Reaberturas": txt(r.get("Reaberturas")), "OS escolhida": os_reab or os_orig})
        d, motivo = data_valida(r.get("Data de abertura"))
        if motivo:
            datas_desc.append({"seq": seq, "Data de abertura": txt(r.get("Data de abertura")), "motivo": motivo})
        acao, conf, local = classificar(r.get("Confirmados"))
        alvos.append({
            "seq": seq, "num_os": os_reab or os_orig, "data_os": d, "acao": acao, "vaz_confirmado": conf, "local_confirmado": local,
            "status_planilha": txt(r.get("Confirmados")), "servico": txt(r.get("Serviço executado")), "obs": txt(r.get("Observações")),
            "endereco": txt(r.get("Endereço")), "numero": norm_num(r.get("Nº do imóvel")),
            "dia": (pd.to_datetime(r.get("Dia")).date() if not vazio(r.get("Dia")) else None),
        })
    return alvos, oss_multiplas, datas_desc


# ----------------------------- validação da chave ---------------------------
def validar_chave(alvos, atual):
    linhas, ok, total = [], 0, 0
    for a in alvos:
        if not a["endereco"]:
            continue
        c = atual.get(a["seq"])
        if c is None:
            continue
        total += 1
        sim = parecido(a["endereco"], c.get("endereco_vaz"))
        na, nb = a["numero"], norm_num(c.get("Num_imovel_vaz"))
        num_igual = (na == nb) if (na and nb) else None
        casa = num_igual is True or (sim >= 0.80 and num_igual is not False)
        a["chave_ok"] = casa
        ok += casa
        if not casa:
            linhas.append({"objectid": a["seq"], "endereco_planilha": a["endereco"], "numero_planilha": na,
                           "endereco_camada": c.get("endereco_vaz"), "numero_camada": nb, "semelhanca": round(sim, 2),
                           "acao": "NÃO GRAVA (endereço e número divergem)"})
    taxa = ok / total if total else 0
    return taxa, ok, total, linhas


# ----------------------------- duplicidades ---------------------------------
def tratar_duplicidades(alvos):
    dups, reinc = [], []
    por_os = defaultdict(list)
    for a in alvos:
        if a["num_os"]:
            por_os[a["num_os"]].append(a)
    for os_, grupo in por_os.items():
        if len(grupo) < 2:
            continue
        chaves = {(norm_end(a["endereco"]), a["numero"]) for a in grupo}
        dias = {a["dia"] for a in grupo}
        seqs = sorted(a["seq"] for a in grupo)
        if len(chaves) == 1 and len(dias) == 1:
            menor = seqs[0]
            for a in grupo:
                if a["seq"] != menor:
                    a["bloquear_os"] = True
                    dups.append({"tipo": "Mesma OS, mesmo endereço e dia (apontamento duplicado)", "num_os": os_, "objectid": a["seq"],
                                 "fica_com_os": menor, "endereco": a["endereco"], "numero": a["numero"], "dia": a["dia"],
                                 "acao": f"OS gravada só no EF.VAZ.{menor}; este não recebe a OS"})
        else:
            for a in grupo:
                a["bloquear_os"] = True
                dups.append({"tipo": "Mesma OS em endereços/dias diferentes (provável erro de digitação)", "num_os": os_, "objectid": a["seq"],
                             "fica_com_os": None, "endereco": a["endereco"], "numero": a["numero"], "dia": a["dia"],
                             "acao": f"NÃO grava a OS em nenhum (SEQs {', '.join(map(str, seqs))}); corrigir na planilha"})
    por_local = defaultdict(list)
    for a in alvos:
        if a["endereco"]:
            por_local[(norm_end(a["endereco"]), a["numero"])].append(a)
    for (end, num), grupo in por_local.items():
        if len(grupo) < 2:
            continue
        por_dia = defaultdict(list)
        for a in grupo:
            por_dia[a["dia"]].append(a)
        for d, g in por_dia.items():
            if len(g) > 1:
                for a in g:
                    dups.append({"tipo": "Mesmo endereço e nº no mesmo dia (possível duplicata)", "num_os": a["num_os"], "objectid": a["seq"],
                                 "fica_com_os": None, "endereco": a["endereco"], "numero": num, "dia": d,
                                 "acao": "só listado (SEQs " + ", ".join(str(x["seq"]) for x in g) + ")"})
        if len(por_dia) > 1:
            reinc.append({"endereco": grupo[0]["endereco"], "numero": num, "qtde": len(grupo),
                          "datas": ", ".join(sorted(str(d) for d in por_dia if d)), "objectids": ", ".join(str(a["seq"]) for a in sorted(grupo, key=lambda x: x["seq"]))})
    return dups, sorted(reinc, key=lambda x: -x["qtde"])


# ----------------------------- comparação -----------------------------------
def montar_edicoes(alvos, atual):
    edits, mudancas, conflitos, sem_par = [], [], [], []

    def setc(upd, attrs, campo, valor, oid):
        if vazio(valor):
            return
        if campo in TAM and isinstance(valor, str):
            valor = valor[:TAM[campo]]
        cur = attrs.get(campo)
        if vazio(cur):
            upd[campo] = valor
            mudancas.append({"objectid": oid, "campo": campo, "de": None, "para": valor})
        elif str(cur).strip().lower() != str(valor).strip().lower():
            conflitos.append({"objectid": oid, "campo": campo, "no_app": cur, "na_planilha": valor})

    for a in alvos:
        tem_algo = a["num_os"] or a["acao"] != "pendente"
        if not tem_algo:
            continue
        attrs = atual.get(a["seq"])
        if attrs is None:
            sem_par.append({k: a[k] for k in ("seq", "num_os", "acao", "status_planilha", "endereco", "dia")})
            continue
        if a.get("chave_ok") is False:
            continue                                  # endereço/número divergem: vai só para VALIDACAO_CHAVE
        oid = a["seq"]
        upd = {}
        app_devolvida = str(attrs.get("status_os") or "").lower() == "devolvida"
        app_confirmado = not vazio(attrs.get("vaz_confirmado"))
        if a["num_os"] and not a.get("bloquear_os"):
            setc(upd, attrs, "num_os", a["num_os"], oid)
            if a["data_os"] and vazio(attrs.get("data_os")):
                upd["data_os"] = ms_meio_dia_br(a["data_os"])
                mudancas.append({"objectid": oid, "campo": "data_os", "de": None, "para": str(a["data_os"])})
        if a["acao"] == "confirmado":
            if app_devolvida:
                conflitos.append({"objectid": oid, "campo": "vaz_confirmado", "no_app": "em REABERTURA (devolvida)", "na_planilha": a["status_planilha"]})
            else:
                setc(upd, attrs, "vaz_confirmado", a["vaz_confirmado"], oid)
                setc(upd, attrs, "local_confirmado", a["local_confirmado"], oid)
                nota = " | ".join(x for x in [a["status_planilha"], a["servico"]] if x)
                setc(upd, attrs, "obs_confimacao", nota or None, oid)
                if a["num_os"] and not a.get("bloquear_os"):
                    setc(upd, attrs, "status_os", "aberta", oid)
        elif a["acao"] == "devolvida":
            if app_confirmado:
                conflitos.append({"objectid": oid, "campo": "status_os", "no_app": f"já confirmado ({attrs.get('vaz_confirmado')})", "na_planilha": a["status_planilha"]})
            else:
                setc(upd, attrs, "status_os", "devolvida", oid)
                motivo = " | ".join(x for x in [a["status_planilha"], a["servico"], a["obs"]] if x)
                setc(upd, attrs, "motivo_devolucao", motivo or None, oid)
        elif a["acao"] == "pendente" and a["num_os"] and not a.get("bloquear_os"):
            if not app_confirmado and not app_devolvida:
                setc(upd, attrs, "status_os", "aberta", oid)
        if upd:
            upd["objectid"] = oid
            edits.append({"attributes": upd})
    return edits, mudancas, conflitos, sem_par


def resumo_etapas(atual, edits):
    depois = {k: dict(v) for k, v in atual.items()}
    for e in edits:
        depois[e["attributes"]["objectid"]].update(e["attributes"])
    antes = pd.Series([etapa(a) for a in atual.values()]).value_counts()
    dep = pd.Series([etapa(a) for a in depois.values()]).value_counts()
    r = pd.DataFrame({"antes": antes, "depois": dep}).fillna(0).astype(int).sort_index()
    r["diferença"] = r["depois"] - r["antes"]
    return r


# ----------------------------- etapas ---------------------------------------
def preparar(gis):
    from arcgis.features import FeatureLayer
    fl = FeatureLayer(URL_CAMADA, gis=gis)
    atual = ler_camada(fl)
    print(f"Camada: {len(atual)} registros")
    df, rep = ler_planilha()
    alvos, oss_mult, datas_desc = montar_alvos(df)
    print(f"Planilha: {len(df)} linhas com SEQ VAZ ({len(rep)} linhas de SEQ repetido)")
    taxa, ok, total, val = validar_chave(alvos, atual)
    print(f"Validação da chave: {ok}/{total} casam = {taxa:.1%} (mínimo {LIMIAR_CHAVE:.0%})")
    if taxa < LIMIAR_CHAVE:
        raise SystemExit("PARADO: a chave SEQ VAZ = objectid não passou na validação. Nada foi feito.")
    dups, reinc = tratar_duplicidades(alvos)
    edits, mud, conf, sem_par = montar_edicoes(alvos, atual)
    return fl, atual, rep, alvos, oss_mult, datas_desc, (taxa, ok, total, val), dups, reinc, edits, mud, conf, sem_par


def simular(gis):
    fl, atual, rep, alvos, oss_mult, datas_desc, (taxa, ok, total, val), dups, reinc, edits, mud, conf, sem_par = preparar(gis)
    resumo = resumo_etapas(atual, edits)
    cls = defaultdict(lambda: {"qtde": 0})
    for a in alvos:
        if a["status_planilha"]:
            k = (a["status_planilha"], a["acao"], a["vaz_confirmado"] or "", a["local_confirmado"] or "")
            cls[k]["qtde"] += 1
    classif = pd.DataFrame([{"texto na planilha (Confirmados)": k[0], "ação": k[1], "vaz_confirmado": k[2], "local_confirmado": k[3], "qtde": v["qtde"]}
                            for k, v in cls.items()]).sort_values("qtde", ascending=False)
    dup_rows = [{"tipo": "SEQ VAZ repetido na planilha", "num_os": None, "objectid": int(s), "fica_com_os": None, "endereco": txt(e), "numero": None, "dia": None,
                 "acao": "fica a linha com data/mais preenchida"} for s, e in zip(rep["SEQ VAZ"], rep["Endereço"])] + dups
    mud_df = pd.DataFrame(mud)
    print("\nEtapas do Fluxo de OS (regra do app):\n" + resumo.to_string())
    print(f"\nRegistros a editar: {len(edits)} | campos: {len(mud)} | conflitos: {len(conf)} | duplicidades: {len(dup_rows)} | "
          f"reincidências: {len(reinc)} | sem par: {len(sem_par)} | chave divergente: {len(val)} | OS múltiplas: {len(oss_mult)} | datas descartadas: {len(datas_desc)}")
    if len(mud_df):
        print("\nCampos que seriam preenchidos:\n" + mud_df["campo"].value_counts().to_string())
    val_df = pd.DataFrame([{"objectid": None, "endereco_planilha": f"TOTAL: {ok}/{total} casam", "numero_planilha": None, "endereco_camada": f"{taxa:.1%}",
                            "numero_camada": None, "semelhanca": None, "acao": f"mínimo exigido {LIMIAR_CHAVE:.0%}"}] + val)
    with pd.ExcelWriter(RELATORIO) as xw:
        resumo.to_excel(xw, sheet_name="RESUMO")
        mud_df.to_excel(xw, sheet_name="MUDANCAS", index=False)
        pd.DataFrame(conf).to_excel(xw, sheet_name="CONFLITOS", index=False)
        pd.DataFrame(dup_rows).to_excel(xw, sheet_name="DUPLICIDADES", index=False)
        pd.DataFrame(reinc).to_excel(xw, sheet_name="REINCIDENCIA", index=False)
        pd.DataFrame(sem_par).to_excel(xw, sheet_name="SEM_PAR", index=False)
        val_df.to_excel(xw, sheet_name="VALIDACAO_CHAVE", index=False)
        classif.to_excel(xw, sheet_name="CLASSIFICACAO", index=False)
        pd.DataFrame(oss_mult).to_excel(xw, sheet_name="OS_MULTIPLAS", index=False)
        pd.DataFrame(datas_desc).to_excel(xw, sheet_name="DATAS_DESCARTADAS", index=False)
    json.dump({"resumo": resumo["depois"].to_dict(), "edits": len(edits)}, open(os.path.join(PASTA, "previsto.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"\nRelatório: {RELATORIO}\nSIMULAÇÃO: nada foi gravado.")


def arquivo_backup_hoje():
    nome = os.path.join(PASTA, f"backup_ocorrencias_{_dt.date.today():%Y%m%d}.json")
    return nome if os.path.exists(nome) else None


def backup(gis):
    from arcgis.features import FeatureLayer
    fl = FeatureLayer(URL_CAMADA, gis=gis)
    fs = fl.query(where="1=1", out_fields="*", return_geometry=True, return_all_records=True)
    regs = [{"attributes": f.attributes, "geometry": f.geometry} for f in fs.features]
    base = os.path.join(PASTA, f"backup_ocorrencias_{_dt.date.today():%Y%m%d}")
    json.dump(regs, open(base + ".json", "w", encoding="utf-8"), ensure_ascii=False, default=str)
    pd.DataFrame([r["attributes"] for r in regs]).to_csv(base + ".csv", index=False, encoding="utf-8-sig")
    print(f"Backup: {len(regs)} registros -> {base}.json / .csv")


def gravar(gis, so_piloto):
    if not arquivo_backup_hoje():
        raise SystemExit('Faça o backup de hoje antes (ETAPA = "backup").')
    fl, atual, *_, edits, mud, conf, sem_par = preparar(gis)     # relê a camada AGORA
    if so_piloto:
        edits = edits[:PILOTO_N]
    if not edits:
        print("Nada a gravar.")
        return
    print(f"\nVai gravar {len(edits)} registro(s) na camada REAL ({'PILOTO' if so_piloto else 'COMPLETO'}).")
    if input('Digite GRAVAR para continuar: ').strip() != "GRAVAR":
        raise SystemExit("Cancelado. Nada foi gravado.")
    log_nome = os.path.join(PASTA, f"log_gravacao_{_dt.datetime.now():%Y%m%d_%H%M%S}.csv")
    ok = falha = 0
    with open(log_nome, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh)
        w.writerow(["objectid", "sucesso", "erro", "campos_gravados_json"])
        for i in range(0, len(edits), LOTE):
            lote = edits[i:i + LOTE]
            res = fl.edit_features(updates=lote)
            for e, r in zip(lote, res.get("updateResults", [])):
                campos = {k: v for k, v in e["attributes"].items() if k != "objectid"}
                w.writerow([e["attributes"]["objectid"], r.get("success"), (r.get("error") or {}).get("description", ""), json.dumps(campos, ensure_ascii=False)])
                ok += bool(r.get("success"))
                falha += not r.get("success")
            print(f"  lote {i // LOTE + 1}: {ok} ok, {falha} falhas até aqui")
    print(f"\nGRAVADO: {ok} ok | {falha} falhas | log: {log_nome}")
    depois = ler_camada(fl)
    cont = pd.Series([etapa(a) for a in depois.values()]).value_counts().sort_index()
    print("\nEtapas na camada agora:\n" + cont.to_string())
    if not so_piloto and os.path.exists(os.path.join(PASTA, "previsto.json")):
        prev = json.load(open(os.path.join(PASTA, "previsto.json"), encoding="utf-8"))["resumo"]
        dif = {k: int(cont.get(k, 0)) - int(v) for k, v in prev.items() if int(cont.get(k, 0)) != int(v)}
        print("Confere com o previsto na simulação." if not dif else f"ATENÇÃO, diferença do previsto (edições no app no meio-tempo?): {dif}")


def desfazer(gis):
    from arcgis.features import FeatureLayer
    logs = sorted(f for f in os.listdir(PASTA) if f.startswith("log_gravacao_"))
    if not logs:
        raise SystemExit("Nenhum log de gravação encontrado.")
    print("Logs:", ", ".join(logs))
    fl = FeatureLayer(URL_CAMADA, gis=gis)
    atual = ler_camada(fl)
    edits = []
    for nome in logs:
        for r in csv.DictReader(open(os.path.join(PASTA, nome), encoding="utf-8-sig")):
            if r["sucesso"] != "True":
                continue
            oid = int(r["objectid"])
            campos = json.loads(r["campos_gravados_json"])
            a = atual.get(oid, {})
            upd = {c: None for c, v in campos.items() if str(a.get(c)) == str(v)}   # só se ainda é o valor que o script gravou
            if upd:
                upd["objectid"] = oid
                edits.append({"attributes": upd})
    print(f"Vai esvaziar campos em {len(edits)} registro(s).")
    if not edits or input('Digite DESFAZER para continuar: ').strip() != "DESFAZER":
        raise SystemExit("Cancelado.")
    ok = 0
    for i in range(0, len(edits), LOTE):
        ok += sum(bool(r.get("success")) for r in fl.edit_features(updates=edits[i:i + LOTE]).get("updateResults", []))
    print(f"Desfeito em {ok} registro(s).")


def main():
    gis = conectar()
    print("Login:", gis.users.me.username)
    {"simular": simular, "backup": backup, "piloto": lambda g: gravar(g, True),
     "aplicar": lambda g: gravar(g, False), "desfazer": desfazer}[ETAPA](gis)


if __name__ == "__main__":
    main()
