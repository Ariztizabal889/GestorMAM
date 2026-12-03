import json
import os
import unittest
from contextlib import contextmanager
from datetime import datetime, timezone
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from postgrest import SyncPostgrestClient

with patch.dict(os.environ, {"SUPABASE_URL": "http://prueba.invalid", "SUPABASE_KEY": "prueba"}), patch("supabase.create_client"):
    import main


@contextmanager
def api_con_base_simulada(responder):
    with httpx.Client(base_url="http://prueba.invalid", transport=httpx.MockTransport(responder)) as http:
        db = SyncPostgrestClient("http://prueba.invalid", http_client=http)
        with patch.object(main, "supabase", db), TestClient(main.app) as api:
            yield api


class OrdenBiblioteca(unittest.TestCase):
    def test_el_alta_y_el_cambio_de_capitulo_actualizan_la_actividad_sin_tocar_la_fecha_de_ingreso(self):
        escrituras = []

        def responder(peticion):
            if peticion.method == "GET":
                self.assertEqual(peticion.url.params["order"], "updated_at.desc.nullslast,id.asc")
                self.assertEqual(peticion.url.params["user_id"], "eq.ana")
                return httpx.Response(200, json=[])
            datos = json.loads(peticion.content)
            escrituras.append(datos)
            return httpx.Response(201 if peticion.method == "POST" else 200, json=[datos])

        ficha = {
            "user_id": "ana", "title": "Mi serie", "media_type": "Serie", "created_at": "1900-01-01",
            "updated_at": "1900-01-01", "total_episodes": {"1": 18, "2": 8}
        }
        antes = datetime.now(timezone.utc)
        with api_con_base_simulada(responder) as api:
            self.assertEqual(api.post("/media/", json=ficha).status_code, 200)
            self.assertEqual(api.put("/media/serie", json={**ficha, "current_episode": 4}).status_code, 200)
            self.assertEqual(api.get("/media/usuario/ana").status_code, 200)
        fechas = [datetime.fromisoformat(datos["updated_at"]) for datos in escrituras]
        self.assertLessEqual(antes, fechas[0])
        self.assertLessEqual(fechas[0], fechas[1])
        self.assertLessEqual(fechas[1], datetime.now(timezone.utc))
        for datos in escrituras:
            self.assertNotIn("created_at", datos)
            self.assertEqual(datos["total_episodes"], {"1": 18, "2": 8})
        self.assertEqual(escrituras[-1]["current_episode"], 4)

    def test_un_registro_ausente_no_se_confirma_como_guardado(self):
        with api_con_base_simulada(lambda req: httpx.Response(200, json=[])) as api:
            res = api.put("/media/ausente", json={"user_id": "ana", "title": "Serie", "media_type": "Serie"})
        self.assertEqual(res.status_code, 404)
