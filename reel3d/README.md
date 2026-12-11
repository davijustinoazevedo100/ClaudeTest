# CLAUDE — Motion Reel 3D

Um showreel de motion design 3D de 30 segundos. **[▶ claude-motion-reel-3d.mp4](claude-motion-reel-3d.mp4)** · 1920×1080 · 60 fps · estéreo · 47 MB

![Quadros do reel](poster.jpg)

Tudo aqui é código. Não há timeline, vídeo, modelos, texturas, HDRIs nem samples: o movimento é easing, física, ruído e alguns splines de câmera escritos à mão. Cada quadro é uma função pura do tempo, renderizada com three.js (WebGL 2) num Chromium controlado pelo Playwright. A trilha é sintetizada com numpy.

## O corte

A trilha está a 120 BPM e cada corte cai num tempo forte.

| t | Cena | O que mostra |
|---|---|---|
| 0 | 01 Ignição | Uma faísca de 12 raios nasce no escuro, cercada de anéis giroscópicos. Vêm duas ondas de choque e a câmera mergulha no núcleo. |
| 4 | 02 Tipografia | "CLAUDE" extrudado em Inter Display Black, com o kerning da própria fonte via HarfBuzz. As letras caem em colcheias com squash & stretch, viram em onda, abrem em leque e voltam no tempo forte. O estúdio é de papel, com sombras suaves de luz de área. |
| 8 | 03 Sistemas | 1.156 colunas instanciadas em um único draw call. Ondas radiais e interferência percorrem o campo, que depois desenha a faísca como mapa de alturas. A câmera vai de grua até a vista de cima e mergulha. |
| 12 | 04 Shaders | Cromo líquido feito de ruído simplex no vertex shader, com as normais reconstruídas na GPU. A forma vira um cubo arredondado (superelipsoide), torce e implode. |
| 16 | 05 Partículas | 120.000 partículas em um draw call: explosão → galáxia espiral → nó toroidal (2,3) → a palavra "IDEIAS", amostrada de tipografia 3D. No fim, viram um fluxo que atravessa a câmera. |
| 20 | 06 Câmera | Voo acelerado por um túnel hexagonal infinito, com rolagem crescente e uma grande-angular de warp. As placas "SEM TIMELINE", "SEM SOFTWARE 3D" e "SÓ CÓDIGO" se partem quando a câmera passa. |
| 24 | 07 Olá | Cartela final: a faísca se monta, as letras se levantam e um feixe de luz varre as faces sobre um piso com reflexo. |

## Acabamento

Cada quadro acumula 12 sub-quadros em ponto flutuante. Eles são deslocados no tempo, o que dá motion blur real com obturador de 180°, e em subpixel, o que dá antialiasing. A luz principal muda de posição dentro de um disco a cada sub-quadro, o que deixa as sombras suaves.

Sobre essa base entram bloom, aberração cromática e tremor de câmera nos impactos, tonemapping Khronos PBR Neutral, vinheta, flashes e grão. Por cima de tudo fica um HUD 2D com timecode, telemetria de câmera e callouts presos a pontos 3D.

A iluminação é procedural: softboxes e faixas de luz são renderizadas num ambiente e pré-filtradas com PMREM.

## Build

```sh
npm install                    # three.js + playwright
npx playwright install chromium
pip install numpy scipy        # trilha
./build.sh                     # trilha → 1.800 quadros → claude-motion-reel-3d.mp4
PREVIEW=1 ./build.sh           # prévia rápida, 1 sub-quadro por quadro
CRF=18 ./build.sh              # encode de uma passagem com qualidade constante (~80 MB)
```

Por padrão o Chromium abre uma janela dentro do `xvfb-run` e usa o llvmpipe do Mesa. Numa máquina sem GPU isso é 3–4× mais rápido que o SwiftShader. `GL=gpu` usa a GPU da máquina e `GL=swiftshader` roda em qualquer lugar. Num container de 4 CPUs sem GPU, os 1.800 quadros levam uns 21 minutos e o encode mais uns 3. Se o render for interrompido, `RESUME=1 ./build.sh` continua de onde parou.

O encode padrão é H.264 em duas passagens a 12 Mb/s, a taxa que o YouTube recomenda para 1080p60, convertido com a matriz de cor BT.709.

Para assistir ao vivo, sirva a pasta (por exemplo `npx serve .`) e abra `index.html`. **Espaço** pausa, **← / →** avança um quadro e clicar navega.

## Arquivos

- `src/reel.js`: linha do tempo, impactos, flashes e composição
- `src/scenes/`: uma cena por arquivo, cada uma uma função pura do tempo
- `src/post.js`: acumulação de sub-quadros, bloom e o shader final
- `src/hud.js`: o HUD 2D
- `src/text3d.js` e `tools/font2three.py`: tipografia 3D com kerning
- `src/env.js`: iluminação baseada em imagem, gerada por código
- `audio.py`: trilha e design de som
- `render.mjs`: renderizador offline paralelo
- `fonts/`: Inter, Instrument Serif e JetBrains Mono, todas sob a SIL Open Font License
