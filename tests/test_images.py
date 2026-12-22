"""Tests des images d'actes : rangement, lecture et rattachement aux sources par leur lien."""

import io
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from arbre import cli, images, stockage
from arbre.validation import ErreurValidation

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
LIEN = "https://archives.example/ark:/1/abc"


class TestImages(unittest.TestCase):
    def setUp(self) -> None:
        self._dossier = tempfile.TemporaryDirectory()
        self.addCleanup(self._dossier.cleanup)
        self.racine = Path(self._dossier.name)
        self.dossier = self.racine / "images"
        self.fichier = self.racine / "telecharge.jpg"
        self.fichier.write_bytes(JPEG)

    def test_nom_stable_et_sans_chemin(self) -> None:
        nom = images.nom_image(LIEN)
        self.assertEqual(nom, images.nom_image(LIEN))
        self.assertNotEqual(nom, images.nom_image(LIEN + "d"))
        self.assertRegex(nom, r"^[0-9a-f]{24}\.jpg$")

    def test_ranger_puis_lire(self) -> None:
        cible = images.ranger(self.dossier, LIEN, self.fichier)
        self.assertEqual(cible, self.dossier / images.nom_image(LIEN))
        self.assertEqual(images.lire(self.dossier, cible.name), JPEG)

    def test_ranger_refuse_ce_qui_n_est_pas_une_image_jpeg(self) -> None:
        self.fichier.write_bytes(b"<html>Acces refuse</html>")
        with self.assertRaises(ErreurValidation):
            images.ranger(self.dossier, LIEN, self.fichier)
        self.assertFalse(self.dossier.exists() and any(self.dossier.iterdir()))

    def test_ranger_refuse_un_lien_vide(self) -> None:
        with self.assertRaises(ErreurValidation):
            images.ranger(self.dossier, "", self.fichier)

    def test_lire_refuse_les_noms_qui_sortent_du_dossier(self) -> None:
        images.ranger(self.dossier, LIEN, self.fichier)
        (self.racine / "secret.jpg").write_bytes(JPEG)
        for nom in ("../secret.jpg", "secret.jpg", "", "a" * 24 + ".png", images.nom_image("autre")):
            self.assertIsNone(images.lire(self.dossier, nom), nom)

    def test_annoter_ne_signale_que_les_images_presentes(self) -> None:
        images.ranger(self.dossier, LIEN, self.fichier)
        sources = [{"titre": "avec", "url": LIEN}, {"titre": "sans", "url": LIEN + "d"}, {"titre": "vide", "url": ""}]
        annotees = images.annoter(self.dossier, sources)
        self.assertEqual([source["image"] for source in annotees], [f"/images/{images.nom_image(LIEN)}", None, None])
        self.assertNotIn("image", sources[0])  # la liste reçue n'est pas modifiée

    def test_annoter_retrouve_un_document_sans_lien_par_sa_reference(self) -> None:
        images.ranger(self.dossier, "Mairie, acte n° 12", self.fichier)
        sources = [
            {"titre": "papier de famille", "url": "", "reference": "Mairie, acte n° 12"},
            {"titre": "autre papier", "url": "", "reference": "Mairie, acte n° 13"},
            {"titre": "le lien passe avant la référence", "url": LIEN, "reference": "Mairie, acte n° 12"},
        ]
        annotees = images.annoter(self.dossier, sources)
        attendue = f"/images/{images.nom_image('Mairie, acte n° 12')}"
        self.assertEqual([source["image"] for source in annotees], [attendue, None, None])

    def test_dossier_a_cote_de_la_base(self) -> None:
        depot = stockage.Depot(self.racine / "test.sqlite")
        with depot.transaction(ecriture=False) as conn:
            self.assertEqual(images.dossier_de(conn).resolve(), self.dossier.resolve())

    def test_commande_image(self) -> None:
        base = str(self.racine / "test.sqlite")
        sortie, erreurs = io.StringIO(), io.StringIO()
        with redirect_stdout(sortie), redirect_stderr(erreurs):
            self.assertEqual(cli.principal(["--base", base, "image", LIEN, str(self.fichier)]), 0)
            self.fichier.write_bytes(b"pas une image")
            self.assertEqual(cli.principal(["--base", base, "image", LIEN + "d", str(self.fichier)]), 1)
        self.assertEqual(images.lire(self.dossier, images.nom_image(LIEN)), JPEG)
        self.assertIn(images.nom_image(LIEN), sortie.getvalue())
        self.assertIn("rien n'a été rangé", erreurs.getvalue())
        self.assertIsNone(images.lire(self.dossier, images.nom_image(LIEN + "d")))


if __name__ == "__main__":
    unittest.main()
