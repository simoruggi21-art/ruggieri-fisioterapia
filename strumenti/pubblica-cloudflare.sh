#!/bin/bash
# Prepara in dist/ i soli file che il sito deve servire. Cloudflare Pages lo esegue a ogni pubblicazione
# (comando: bash strumenti/pubblica-cloudflare.sh, cartella di uscita: dist).
# Tutto il resto (codice del server, prove, note) resta nel repository e non va online.
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist
mkdir dist
cp ./*.html ./*.txt ./*.xml ./*.svg ./*.png dist/
cp -R css js fonts guide dist/
cp _headers dist/

# Ogni articolo del blog vive su /blog/<slug> ed è servito da blog-post.html. Cloudflare toglie
# ".html" dagli indirizzi: la destinazione va scritta senza, altrimenti il browser viene reindirizzato.
printf '/blog/*  /blog-post  200\n' > dist/_redirects
