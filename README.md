# 🎤 Plataforma de Karaokê

Site simples de karaokê para cantar com os colegas: pesquise a música, veja a
relação de versões ao lado e, ao tocar em **Cantar**, o vídeo de karaokê toca
**dentro da plataforma**, sem precisar ir ao YouTube. Não precisa de assinatura
do YouTube (podem aparecer anúncios do próprio YouTube).

## Como funciona

- A busca é feita no servidor, direto nos resultados reais do YouTube,
  filtrando só vídeos de karaokê/playback com letra.
- Canais bem avaliados (Ponto do Karaokê, Muramatsu Karaoke, Karaokê Show
  Oficial, Viguiba Karaokê, Músicas de Karaokê Brasil, Power Mix Karaokê
  Oficial, Karaokê no Tom, Sing King, KaraFun, Stingray Karaoke e Party Tyme
  Karaoke) vêm primeiro, marcados com ★.
- Antes de listar, o servidor confere pelo oEmbed do YouTube se o canal
  permite tocar o vídeo incorporado; os que permitem vêm primeiro.
- O vídeo toca no player oficial do YouTube incorporado à página. Nenhum
  vídeo é baixado ou retransmitido.
- Fila da festa (com nome de quem vai cantar), favoritos e histórico ficam
  salvos no navegador de cada aparelho. Sem banco de dados, sem login.

## Rodar no computador

Requer Node 18 ou mais novo. Não há dependências para instalar.

```bash
npm start
# abra http://localhost:3000
```

## Publicar na Railway

1. Na Railway, crie um **novo projeto** (ou um novo serviço) a partir deste
   repositório do GitHub: **New Project → Deploy from GitHub repo** e escolha
   `plataforma-karaoke`.
2. Não precisa configurar nenhuma variável: o site escuta em `0.0.0.0` na
   porta que a Railway entrega na variável `PORT`.
3. Em **Settings → Networking**, clique em **Generate Domain** para ganhar o
   endereço público do site.
4. Abra o endereço no celular, tablet, computador ou TV e cante. 🎶

Atualizações futuras: basta enviar código novo para o repositório que a
Railway republica sozinha.
