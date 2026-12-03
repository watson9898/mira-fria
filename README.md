# Mira Fria

Jogo de tiro de precisão numa cidade 3D, feito para o navegador (three.js). Instala como app no celular (PWA) e funciona sem internet depois da primeira abertura.

**Jogar:** https://mira-fria.app-rotina.workers.dev

## Como jogar
- **Celular:** arraste para olhar; botões *Luneta*, *Fôlego* (segure para firmar a mira) e *Atirar*; barra lateral = zoom.
- **PC:** arraste para olhar • botão direito ou Q = luneta • roda = zoom • Shift = fôlego • clique ou Espaço = atirar.
- A bala cai com a distância e o vento a empurra: use os pontos do retículo e o cartão de tiro.
- Identifique o alvo pela roupa. Acertar um inocente encerra a missão.

## Instalar no celular
Abra o link no Chrome (Android) ou Safari (iPhone) e escolha **Adicionar à tela inicial / Instalar app**.

## Rodar localmente
```
cd web
python -m http.server 5330
```
e abra http://127.0.0.1:5330/

## Créditos
- Personagens e animações: [Quaternius](https://quaternius.com) (CC0)
- Texturas e céu HDR: [Poly Haven](https://polyhaven.com) (CC0)
- Motor 3D: [three.js](https://threejs.org) (MIT)
