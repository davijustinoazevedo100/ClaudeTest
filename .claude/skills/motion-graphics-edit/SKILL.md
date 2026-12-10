---
name: motion-graphics-edit
description: Edita um vídeo falado (webcam, selfie, talking head) com motion graphics que seguem o que a pessoa fala e os gestos das mãos — texto atrás da cabeça, objetos holográficos rastreados na palma, telas seguras entre as mãos com os dedos na frente, legendas palavra por palavra, zooms, glitch e design de som sintetizado. Use quando pedirem "edita esse vídeo com motion graphics", "estilo do vídeo do Opus", efeitos que acompanham a fala/gestos, ou edição criativa de um vídeo enviado. Also triggers in English: motion graphics edit of a talking-head video, hand-tracked graphics, kinetic captions.
---

# Edição com motion graphics que seguem a fala e as mãos

Pipeline 100% em código: cada quadro é uma função pura de (número do quadro, placa de vídeo, recorte da
pessoa, rastreamento). Um projeto completo e testado está em `template/` (foi usado no vídeo "Opus 5.5",
cópia viva em `opus-edit/` na raiz do repositório). **Comece copiando o template e reescreva só as cenas.**

```
analyze.py  → placa graduada 1080p + recorte (alpha PNG) + mãos/rosto (MediaPipe) a 30 fps
rig.py      → sinais suavizados: face, palma que segura, pinça, mãos em "L" (+ keyframes manuais)
edit.js     → as cenas (canvas 2D), legendas, câmera virtual, pós (glitch, flash, vinheta)
sound.py    → voz limpa + trilha sintetizada com ducking + 1 SFX por gráfico
render.mjs  → Playwright, 4 workers, PNGs   ·   build.sh → tudo + ffmpeg x264
```

## Fluxo de trabalho

1. **Inspecionar**: `ffprobe` (vídeo de webcam costuma ser VFR → normalizar com `fps=30`), contact sheet
   (`fps=1,scale=320:-1,tile=6x5`) e ler a imagem para ver gestos.
2. **Transcrever com tempos por palavra** (`template/transcribe.py`). Corrija nomes à mão (o ASR erra
   "Anthropic", "Opus 5.5", "GPT-6"). Palavra ininteligível: deixe fora da legenda e avise o usuário.
3. **Rastrear** (`analyze.py`) e imprimir um resumo das mãos a cada 0.2 s (pulso 0, MCP 9, indicador 8,
   polegar 4) cruzado com as palavras. É isso que diz *onde* cada gráfico vai.
4. **Roteiro**: uma tabela tempo → fala → gráfico. Cada frase importante ganha um gráfico; gestos ganham
   gráficos rastreados ("na minha mão" → objeto na palma; "esticar" → objeto entre duas mãos;
   "essa tela" com mãos em L → painel entre as mãos; "sumir" → implosão + partículas).
5. **Implementar cenas** em `edit.js` (ver receitas abaixo), renderizar quadros soltos
   (`node render.mjs --out work/test --frames 100,300,...`), montar grades 3×2 e **olhar** antes do render completo.
6. **Som** (`sound.py`): cues com os mesmos tempos do `edit.js`. Conferir com níveis e espectrograma
   (`showspectrumpic`) — não dá para ouvir.
7. **Render completo + revisão densa** dos trechos rastreados (grade a cada 4–8 quadros), corrigir, re-render.
8. **Entregar** o MP4 com SendUserFile. Ver "Privacidade" antes de commitar vídeo.

## Estilo (o que fez o resultado ficar bom)

- Paleta: laranja `#FF6A2B`, ciano holograma `#5EF2FF`, lima `#C8FF2E`, vermelho `#FF2D46`, papel `#F4EFE6`, tinta `#07080C`.
- Fontes (OFL, em `template/fonts`): Anton (títulos gigantes), Inter 900 (legendas/UI), JetBrains Mono (HUD), Instrument Serif itálico (acentos tipo "puf!").
- Legendas: Inter 900 60px MAIÚSCULAS, contorno preto 11px, palavra ativa numa caixa colorida levemente girada que desliza entre palavras; palavras-chave coloridas. Mover a legenda para a esquerda quando a mão/objeto ocupa o canto inferior direito.
- Easing sempre expressivo: `outExpo` para entradas, `outBack` para pops/carimbos, `outElastic` para molas, `inExpo` para saídas. Nada linear.
- Câmera virtual: punch-in no rosto em palavras-chave (z 1.1–1.25, centro = rosto, limitado às bordas), tremida em cada impacto (com zoom extra para não mostrar borda).
- Pós: flash branco curto nos impactos, glitch de fatias em transições, vinheta, grain no encode (`noise=c0s=3`).
- Densidade: sempre algo acontecendo, mas um gráfico principal por frase.

## Receitas e armadilhas (aprendidas na prática)

- **Recorte da pessoa precisa ser alpha.** PNG em tons de cinza é opaco no canvas e `source-in` vira o quadro todo. Salvar BGRA com A = máscara.
- **Texto atrás da cabeça**: desenhe em *espaço de tela*, depois componha a pessoa (placa × recorte com a mesma câmera) por cima. Cabeça grande no quadro esconde o meio de qualquer palavra centralizada — **divida em volta da cabeça** ("OPUS" | cabeça | "5.5") ou ponha o bloco num lado, usando a posição do rosto já transformada pela câmera.
- Escureça o fundo (~0.5) enquanto houver texto atrás, senão some na parede clara.
- **Objeto na palma**: centro da palma = média dos pontos 0,5,9,13,17; objeto acima dela (~1.45 R); tamanho constante (o tamanho da mão rastreada oscila muito).
- **Detector perde mãos** abertas na parte de baixo/borrão: marque keyframes manuais a partir de uma grade com `drawgrid` (células de 0.1) e misture com as detecções no `rig.py`.
- **Esticar**: mapear vértices da esfera ao longo do eixo base→pinça com pescoço afinando; soltar com `outElastic` no comprimento; overshoot negativo vira achatamento — **limite** (`min(.45, -S*.3)`) senão vira uma linha. Comece a soltar quando a mão *começa* a descer, não quando o rastreamento acaba.
- **Tela entre mãos em L**: esquerda/direita = média x dos pontos 5–8 de cada indicador (±0.016), topo = pontas dos indicadores, base = pontas dos polegares; rotação = 0.6 × ângulo. Depois redesenhe as mãos por cima: máscara de esqueleto (linhas grossas ~0.2 × tamanho da mão + polígono da palma, blur 3px) ∩ recorte, `source-in` placa.
- Etiquetas/callouts nunca em cima do rosto: coloque acima/ao lado do objeto, do lado oposto ao rosto, com clamp na borda.
- Caixa de destaque da legenda deve aparecer junto com a primeira palavra (senão pisca uma caixa vazia).
- Miniaturas em grade enganam (texto repetido parece sobreposto): confira em resolução cheia antes de "consertar".

## Som

- Voz: `highpass=85, afftdn=nf=-30, EQ -3dB@300 +3dB@3.2k, acompressor`, normalizar para −17 dBFS RMS na fala.
- Trilha: pad + kick/clap/hats + baixo (oitava ≥ 55 Hz, passa-alta 45 Hz), −31 dBFS RMS, ducking por envelope da voz; **some** nas pausas cômicas e volta com impacto.
- SFX (todos sintetizados): impacto em slams/carimbos, whoosh em entradas/saídas, cliques em digitação, sinos em brilhos, zap subindo/descendo em liga/desliga de tela, bloops em pops, "apito" cuja altura segue o comprimento do esticão, boing na mola, sucção+puf no sumiço, riser antes do clímax.
- Limitador suave a −1 dBFS; fade de 50 ms no fim.

## Ambiente (nuvem)

- HuggingFace e servidores de modelos costumam estar bloqueados; **GitHub Releases funciona**: modelos sherpa-onnx (`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8` dá timestamps por token e entende português; `sherpa-onnx-whisper-turbo` para texto). MediaPipe baixa de `storage.googleapis.com`.
- `pip install mediapipe opencv-python-headless sherpa-onnx scipy`; MediaPipe 0.10+/1.x exige `apt-get install -y libegl1 libgles2`. `npm install playwright` (Chromium em `/opt/pw-browsers`).
- Render de ~780 quadros 1080p: ~70 s com 4 workers; encode ~80 s.

## Responsabilidade e privacidade

- Gráficos com dados (benchmarks, rankings) que você inventa: sem números, e marcados "*gráfico ilustrativo*" na tela.
- Sem logos de empresas reais; só o nome em texto.
- **Não commite o vídeo da pessoa (nem quadros com o rosto) num repositório público sem perguntar.** Deixe `source/` e `*.mp4` no `.gitignore`, entregue o MP4 por SendUserFile e ofereça subir se ela quiser.
