"""Read the Carblock XLSX with openpyxl. Only pass the result to the private import transaction."""
import json
import re
from openpyxl import load_workbook


def prepare(path):
    sheet = load_workbook(path, read_only=True, data_only=True)["Clientes"]
    rows = iter(sheet.values)
    headers = ("Código/ID", "Nome / Razão Social", "Tipo", "CPF / CNPJ",
               "Telefone", "E-mail", "Cidade / UF", "Status")
    if next(rows) != headers:
        raise ValueError("Confira a ordem das colunas")
    records = {}
    for line, row in enumerate(rows, 2):
        code, name, kind, doc, phone, email, place, status = row
        city, uf = place.rsplit("/", 1)
        key = re.sub(r"[./\s-]", "", str(doc))
        item = dict(document=key, name=name.strip(), email=email.strip(),
                    phone=re.sub(r"\D", "", str(phone)),
                    tipo_pessoa={"Pessoa física": "PF", "Pessoa jurídica": "PJ"}[kind],
                    cidade=city.strip(), uf=uf.strip().upper(),
                    active={"Ativo": True, "Inativo": False}[status],
                    codigo_externo=str(code))
        if key in records and records[key] != item:
            raise ValueError(f"Duplicidade divergente na linha {line}")
        records[key] = item
    return json.dumps(list(records.values()), ensure_ascii=False)
