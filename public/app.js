'use strict';

const $ = (id) => document.getElementById(id);

const palco = $('palco');
const palcoInfo = $('palco-info');
const resultadosEl = $('resultados');
const statusEl = $('resultados-status');
const tituloResultados = $('resultados-titulo');

let resultadosAtuais = [];
let videoAtual = null;
let indiceAtual = -1;
let tentativaDominio = 0;
let temporizadorPlayer = null;
let playerRespondeu = false;

function escapar(texto) {
  return String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------- armazenamento no navegador (fila, favoritos, histórico) ----------
function lerLista(chave) {
  try {
    const valor = JSON.parse(localStorage.getItem(chave) || '[]');
    return Array.isArray(valor) ? valor : [];
  } catch {
    return [];
  }
}
function gravarLista(chave, lista) {
  try {
    localStorage.setItem(chave, JSON.stringify(lista));
  } catch {
    /* navegador sem armazenamento: a plataforma continua funcionando */
  }
}
let fila = lerLista('karaoke-fila');
let favoritos = lerLista('karaoke-favoritos');
let historico = lerLista('karaoke-historico');

// ---------- busca ----------
async function buscar(consulta, rotulo) {
  statusEl.textContent = 'Procurando versões de karaokê…';
  tituloResultados.textContent = rotulo ? `Versões de karaokê — ${rotulo}` : 'Versões de karaokê';
  resultadosEl.innerHTML = '';
  try {
    const resposta = await fetch(`/api/search?q=${encodeURIComponent(consulta)}`);
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.error || 'A busca falhou.');
    resultadosAtuais = dados.results || [];
    if (resultadosAtuais.length === 0) {
      statusEl.innerHTML =
        'Nenhuma versão de karaokê encontrada para essa pesquisa. Tente o nome da música com o cantor.';
      return;
    }
    const recomendados = resultadosAtuais.filter((v) => v.recommended).length;
    statusEl.textContent = `${resultadosAtuais.length} versões encontradas` +
      (recomendados ? `, ${recomendados} de canais recomendados (★) primeiro.` : '.');
    desenharResultados();
  } catch (erro) {
    statusEl.innerHTML =
      `${escapar(erro.message)} <button type="button" class="botao" id="btn-tentar-busca">Tentar de novo</button>`;
    const botao = $('btn-tentar-busca');
    if (botao) botao.addEventListener('click', () => buscar(consulta, rotulo));
  }
}

function desenharResultados() {
  resultadosEl.innerHTML = resultadosAtuais
    .map((video, i) => {
      const meta = [
        video.recommended ? '<span class="recomendado">★ recomendado</span>' : '',
        escapar(video.channel),
        video.duration ? escapar(video.duration) : '',
        video.viewsText ? escapar(video.viewsText) : '',
        video.embeddable === false
          ? '<span class="nao-incorpora">o canal não deixa tocar aqui dentro</span>'
          : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const podeCantar = video.embeddable !== false;
      return `
      <article class="cartao${videoAtual && videoAtual.id === video.id ? ' tocando' : ''}">
        ${video.thumbnail ? `<img src="${escapar(video.thumbnail)}" alt="" loading="lazy">` : ''}
        <div class="cartao-corpo">
          <p class="cartao-titulo">${escapar(video.title)}</p>
          <p class="cartao-meta">${meta}</p>
          <div class="cartao-acoes">
            <button type="button" class="botao botao-cantar" data-cantar="${i}" ${podeCantar ? '' : 'disabled title="Este canal não permite tocar fora do YouTube"'}>🎤 Cantar</button>
            <button type="button" class="botao" data-fila="${i}">+ Fila</button>
            <button type="button" class="botao" data-favorito="${i}" aria-label="Favoritar">♥</button>
          </div>
        </div>
      </article>`;
    })
    .join('');

  resultadosEl.querySelectorAll('[data-cantar]').forEach((botao) =>
    botao.addEventListener('click', () => {
      const i = Number(botao.dataset.cantar);
      prepararPalco(resultadosAtuais[i], i);
    })
  );
  resultadosEl.querySelectorAll('[data-fila]').forEach((botao) =>
    botao.addEventListener('click', () => adicionarNaFila(resultadosAtuais[Number(botao.dataset.fila)]))
  );
  resultadosEl.querySelectorAll('[data-favorito]').forEach((botao) =>
    botao.addEventListener('click', () => alternarFavorito(resultadosAtuais[Number(botao.dataset.favorito)]))
  );
}

// ---------- palco ----------
function prepararPalco(video, indice) {
  if (!video) return;
  videoAtual = video;
  indiceAtual = typeof indice === 'number' ? indice : resultadosAtuais.findIndex((v) => v.id === video.id);
  clearTimeout(temporizadorPlayer);
  palco.innerHTML = `
    ${video.thumbnail ? `<img class="capa" src="${escapar(video.thumbnail)}" alt="Capa do vídeo">` : ''}
    <button type="button" class="play-grande" id="btn-play" aria-label="Tocar o karaokê aqui dentro">
      <span class="circulo">▶</span>
      <span>Toque para cantar aqui dentro</span>
    </button>`;
  $('btn-play').addEventListener('click', () => tocarNoPalco(0));
  palcoInfo.hidden = false;
  $('palco-titulo').textContent = video.title;
  $('palco-canal').textContent = video.channel + (video.recommended ? ' · ★ canal recomendado' : '');
  $('link-youtube').href = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`;
  atualizarBotaoFavoritar();
  desenharResultados();
  palco.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function tocarNoPalco(tentativa) {
  if (!videoAtual) return;
  tentativaDominio = tentativa;
  playerRespondeu = false;
  const dominio = tentativa === 0 ? 'www.youtube-nocookie.com' : 'www.youtube.com';
  const origem = encodeURIComponent(window.location.origin);
  const src =
    `https://${dominio}/embed/${encodeURIComponent(videoAtual.id)}` +
    `?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${origem}`;
  palco.innerHTML = `
    <iframe id="player" src="${src}" title="Karaokê: ${escapar(videoAtual.title)}"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowfullscreen></iframe>
    <div class="carregando" id="carregando">Abrindo o vídeo…</div>`;

  registrarHistorico(videoAtual);

  // Aperto de mão com o player oficial: sem este "listening", o YouTube não
  // avisa que está pronto nem que a música terminou.
  const iframe = $('player');
  const apertarMao = () => {
    if (playerRespondeu || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'listening', id: videoAtual.id, channel: 'widget' }),
      `https://${dominio}`
    );
  };
  iframe.addEventListener('load', apertarMao);
  const intervaloMao = setInterval(() => {
    if (playerRespondeu) clearInterval(intervaloMao);
    else apertarMao();
  }, 700);
  setTimeout(() => clearInterval(intervaloMao), 26000);

  clearTimeout(temporizadorPlayer);
  temporizadorPlayer = setTimeout(() => {
    if (playerRespondeu) return;
    if (tentativaDominio === 0) {
      tocarNoPalco(1); // tenta o outro domínio do YouTube
    } else {
      mostrarAvisoFalha();
    }
  }, 12000);
}

function mostrarAvisoFalha() {
  clearTimeout(temporizadorPlayer);
  palco.innerHTML = `
    <div class="palco-aviso">
      <p class="palco-aviso-titulo">O vídeo não carregou aqui dentro.</p>
      <p>Não é falta de assinatura — cantar aqui não precisa. Tente de novo ou outra versão da lista.</p>
      <div class="palco-acoes">
        <button type="button" class="botao botao-principal" id="btn-tentar-player">↻ Tentar de novo</button>
        <button type="button" class="botao" id="btn-outra-versao-aviso">Outra versão</button>
        <a class="botao botao-link" target="_blank" rel="noopener"
           href="https://www.youtube.com/watch?v=${encodeURIComponent(videoAtual.id)}">Ver no YouTube</a>
      </div>
    </div>`;
  $('btn-tentar-player').addEventListener('click', () => prepararPalco(videoAtual, indiceAtual));
  $('btn-outra-versao-aviso').addEventListener('click', outraVersao);
}

// Sinais do player oficial do YouTube (enablejsapi): pronto, tocando, terminou.
window.addEventListener('message', (evento) => {
  if (!/youtube(-nocookie)?\.com$/.test(new URL(evento.origin).hostname)) return;
  let dados = evento.data;
  if (typeof dados === 'string') {
    try { dados = JSON.parse(dados); } catch { return; }
  }
  if (!dados || typeof dados !== 'object') return;
  if (dados.event === 'onReady' || dados.event === 'infoDelivery' || dados.event === 'onStateChange') {
    if (!playerRespondeu) {
      playerRespondeu = true;
      clearTimeout(temporizadorPlayer);
      const carregando = $('carregando');
      if (carregando) carregando.remove();
    }
  }
  const estado =
    dados.event === 'onStateChange' ? dados.info :
    dados.info && typeof dados.info === 'object' ? dados.info.playerState : null;
  if (estado === 0) proximaDaFila(); // terminou: chama a próxima da fila
});

// Extrai o nome da música (e do cantor, quando vem no título) tirando as
// palavras de karaokê, para pesquisar outras versões da MESMA música — e não
// simplesmente pegar o próximo item da lista, que pode ser outra música
// (por exemplo nas listas de estilo ou na tela inicial).
function nomeDaMusica(titulo) {
  let nome = String(titulo || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .split('|')[0]
    .replace(/🎤|🎵|🎶|📝|▶️?/g, ' ')
    .replace(/karaok[eê]/gi, ' ')
    .replace(/\b(playback|sem vocal|com letra|letra|version|ao vivo|oficial|hd|4k)\b/gi, ' ')
    .replace(/vers[ãa]o/gi, ' ')
    .replace(/\s*[-–—/]\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Título no formato "Música - Cantor -" depois da limpeza: apara pontas.
  nome = nome.replace(/^[-–—\s]+|[-–—\s]+$/g, '');
  return nome || String(titulo || '').trim();
}

async function outraVersao() {
  if (!videoAtual) return;
  const atual = videoAtual;
  const termo = nomeDaMusica(atual.title);
  statusEl.textContent = `Procurando outra versão de “${termo}”…`;
  try {
    const resposta = await fetch(`/api/search?q=${encodeURIComponent(termo)}`);
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.error || 'A busca falhou.');
    const versoes = dados.results || [];
    // Gira dentro das versões da mesma música: a partir da atual, a próxima
    // que toca aqui dentro; se a atual não estiver na lista, a primeira outra.
    const posicaoAtual = versoes.findIndex((v) => v.id === atual.id);
    let escolhida = -1;
    for (let passo = 1; passo <= versoes.length; passo++) {
      const i = (posicaoAtual + passo) % versoes.length;
      if (versoes[i].id !== atual.id && versoes[i].embeddable !== false) {
        escolhida = i;
        break;
      }
    }
    if (escolhida === -1) {
      statusEl.textContent = `Não achei outra versão de “${termo}” que toque aqui dentro.`;
      return;
    }
    resultadosAtuais = versoes;
    tituloResultados.textContent = `Versões de karaokê — ${termo}`;
    const recomendados = versoes.filter((v) => v.recommended).length;
    statusEl.textContent = `${versoes.length} versões encontradas` +
      (recomendados ? `, ${recomendados} de canais recomendados (★) primeiro.` : '.');
    const campo = $('campo-busca');
    if (campo) campo.value = termo;
    prepararPalco(versoes[escolhida], escolhida);
  } catch (erro) {
    statusEl.textContent = `${erro.message} Toque em “Outra versão” para tentar de novo.`;
  }
}

// ---------- fila, favoritos, histórico ----------
function adicionarNaFila(video) {
  if (!video) return;
  const cantor = $('nome-cantor').value.trim() || 'Colega';
  fila.push({ ...video, cantor });
  gravarLista('karaoke-fila', fila);
  desenharFila();
  statusEl.textContent = `“${video.title}” entrou na fila para ${cantor}.`;
}

function proximaDaFila() {
  if (!fila.length) return;
  const proxima = fila.shift();
  gravarLista('karaoke-fila', fila);
  desenharFila();
  prepararPalco(proxima);
  statusEl.textContent = `Agora é a vez de ${proxima.cantor || 'Colega'} 🎤`;
}

function desenharFila() {
  $('fila-vazia').hidden = fila.length > 0;
  $('fila').innerHTML = fila
    .map(
      (item, i) => `
      <li>
        <span class="item-texto"><span class="item-cantor">${escapar(item.cantor || 'Colega')}</span> — ${escapar(item.title)}</span>
        <button type="button" class="botao" data-fila-cantar="${i}">Cantar</button>
        <button type="button" class="botao" data-fila-remover="${i}" aria-label="Remover da fila">✕</button>
      </li>`
    )
    .join('');
  $('fila').querySelectorAll('[data-fila-cantar]').forEach((botao) =>
    botao.addEventListener('click', () => {
      const [item] = fila.splice(Number(botao.dataset.filaCantar), 1);
      gravarLista('karaoke-fila', fila);
      desenharFila();
      prepararPalco(item);
    })
  );
  $('fila').querySelectorAll('[data-fila-remover]').forEach((botao) =>
    botao.addEventListener('click', () => {
      fila.splice(Number(botao.dataset.filaRemover), 1);
      gravarLista('karaoke-fila', fila);
      desenharFila();
    })
  );
}

function alternarFavorito(video) {
  if (!video) return;
  const existe = favoritos.some((v) => v.id === video.id);
  favoritos = existe ? favoritos.filter((v) => v.id !== video.id) : [video, ...favoritos].slice(0, 60);
  gravarLista('karaoke-favoritos', favoritos);
  desenharFavoritos();
  atualizarBotaoFavoritar();
}

function atualizarBotaoFavoritar() {
  if (!videoAtual) return;
  const favorito = favoritos.some((v) => v.id === videoAtual.id);
  $('btn-favoritar').textContent = favorito ? '♥ Favoritado' : '♥ Favoritar';
}

function desenharFavoritos() {
  $('favoritos-vazio').hidden = favoritos.length > 0;
  $('favoritos').innerHTML = favoritos
    .map(
      (video, i) => `
      <li>
        <span class="item-texto">${escapar(video.title)}</span>
        <button type="button" class="botao" data-fav-cantar="${i}">Cantar</button>
        <button type="button" class="botao" data-fav-remover="${i}" aria-label="Remover dos favoritos">✕</button>
      </li>`
    )
    .join('');
  $('favoritos').querySelectorAll('[data-fav-cantar]').forEach((botao) =>
    botao.addEventListener('click', () => prepararPalco(favoritos[Number(botao.dataset.favCantar)]))
  );
  $('favoritos').querySelectorAll('[data-fav-remover]').forEach((botao) =>
    botao.addEventListener('click', () => alternarFavorito(favoritos[Number(botao.dataset.favRemover)]))
  );
}

function registrarHistorico(video) {
  historico = [video, ...historico.filter((v) => v.id !== video.id)].slice(0, 30);
  gravarLista('karaoke-historico', historico);
  desenharHistorico();
}

function desenharHistorico() {
  $('historico-vazio').hidden = historico.length > 0;
  $('historico').innerHTML = historico
    .map(
      (video, i) => `
      <li>
        <span class="item-texto">${escapar(video.title)}</span>
        <button type="button" class="botao" data-hist-cantar="${i}">Cantar</button>
      </li>`
    )
    .join('');
  $('historico').querySelectorAll('[data-hist-cantar]').forEach((botao) =>
    botao.addEventListener('click', () => prepararPalco(historico[Number(botao.dataset.histCantar)]))
  );
}

// ---------- ligações da página ----------
$('busca').addEventListener('submit', (evento) => {
  evento.preventDefault();
  const consulta = $('campo-busca').value.trim();
  if (consulta.length >= 2) buscar(consulta);
});

document.querySelectorAll('.chip').forEach((chip) =>
  chip.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((c) => c.classList.remove('ativo'));
    chip.classList.add('ativo');
    $('campo-busca').value = '';
    buscar(chip.dataset.busca, chip.textContent.trim());
  })
);

$('btn-tela-cheia').addEventListener('click', () => {
  const alvo = $('player') || palco;
  const pedir = alvo.requestFullscreen || alvo.webkitRequestFullscreen;
  if (pedir) {
    const resultado = pedir.call(alvo);
    if (resultado && resultado.catch) resultado.catch(() => {});
  } else {
    // iPhone (Safari) não deixa a página pedir tela cheia: quem faz é o
    // botão de tela cheia do próprio player do YouTube.
    statusEl.textContent =
      'No iPhone, toque no botão de tela cheia dentro do vídeo (canto do player) para ampliar.';
  }
});
$('btn-favoritar').addEventListener('click', () => alternarFavorito(videoAtual));
$('btn-outra-versao').addEventListener('click', outraVersao);
$('btn-proxima').addEventListener('click', proximaDaFila);

// Se uma miniatura falhar, esconde a imagem em vez de mostrar ícone quebrado.
document.addEventListener(
  'error',
  (evento) => {
    if (evento.target && evento.target.tagName === 'IMG') evento.target.style.display = 'none';
  },
  true
);

desenharFila();
desenharFavoritos();
desenharHistorico();
buscar('sucessos brasileiros karaokê playback com letra', 'sucessos brasileiros');

// ---------- manual ----------
const manualFundo = $('manual-fundo');
function abrirManual() {
  manualFundo.hidden = false;
  $('fechar-manual').focus();
}
function fecharManual() {
  manualFundo.hidden = true;
  $('abrir-manual').focus();
}
$('abrir-manual').addEventListener('click', abrirManual);
$('fechar-manual').addEventListener('click', fecharManual);
manualFundo.addEventListener('click', (evento) => {
  if (evento.target === manualFundo) fecharManual();
});
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && !manualFundo.hidden) fecharManual();
});

// ---------- contador de visitas ----------
(async () => {
  try {
    const jaContou = sessionStorage.getItem('karaoke-visita-contada');
    const resposta = await fetch('/api/views');
    const dados = await resposta.json();
    if (!jaContou) sessionStorage.setItem('karaoke-visita-contada', '1');
    if (dados && typeof dados.total === 'number') {
      $('contador').textContent = `👁 ${dados.total.toLocaleString('pt-BR')} visitas`;
    }
  } catch { /* sem contador, a plataforma continua */ }
})();
