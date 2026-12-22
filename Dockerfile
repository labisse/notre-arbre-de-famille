FROM python:3.14-slim

RUN useradd --system --uid 10001 arbre
WORKDIR /app
COPY serveur.py ./
COPY arbre ./arbre
COPY web ./web
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 ARBRE_BASE=/donnees/arbre.sqlite ARBRE_PORT=8080

# Le volume appartient à root : on le confie à « arbre », puis on abandonne les droits d'administrateur.
CMD ["sh", "-c", "chown -R arbre:arbre /donnees && exec setpriv --reuid=arbre --regid=arbre --init-groups --no-new-privs python serveur.py"]
