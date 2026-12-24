# Winzapp

App Windows leve sobre o **WhatsApp Web** oficial, com duas contas lado a lado:
**Pessoal** e **Business**, cada uma com sessão isolada e persistente.

Versão 0.2.

## O que ele faz

- **Duas contas isoladas**: Pessoal e Business em abas no topo, cada uma com sua
  própria sessão (partições `persist:pessoal` e `persist:business` do Chromium).
  É como ter dois perfis de navegador separados: login, cookies e dados não se misturam.
- **Troca rápida**: clique na aba, `Ctrl+1` (Pessoal) / `Ctrl+2` (Business), ou os
  **botões laterais do mouse**: voltar vai para Pessoal, avançar vai para Business.
- **Bandeja do sistema**: fechar a janela minimiza para a bandeja, sem desconectar
  (configurável). Clique no ícone mostra/oculta; menu da bandeja tem Abrir,
  trocar de conta e Sair.
- **Configurações (engrenagem no canto direito da barra superior)**:
  - **Atalho global mostrar/ocultar**: nenhum vem ativo por padrão (o antigo
    `Ctrl+Alt+W` digitava "?" em teclado ABNT e foi removido). Na engrenagem dá
    para capturar a combinação que você quiser, ou deixar sem atalho. Se a
    combinação já estiver em uso por outro programa, o Winzapp avisa e não salva.
  - Iniciar com o Windows, iniciar minimizado na bandeja, fechar minimiza para
    a bandeja (ligado/desligado) e notificações por conta.
  - As configurações ficam em `settings.json` na pasta de dados do app
    (`%APPDATA%\Winzapp`) e persistem entre sessões.
- **Notificações**: as notificações do WhatsApp Web são permitidas e chegam pelo Windows.
  A contagem de não lidas aparece nas abas, no título da janela e no ícone da bandeja
  (lida do título da página, ex.: `(3) WhatsApp`).
- **Zoom por conta**: `Ctrl` + `+` / `-` / `0`, lembrado separadamente para cada conta.
- **Links externos** abrem no navegador padrão; **downloads** vão para a pasta Downloads,
  com aviso ao concluir.
- **Janela** lembra tamanho, posição e estado maximizado; a última conta usada reabre ativa.
- Instância única: abrir de novo só traz a janela existente para a frente.

## Como usar (Windows)

### Opção 1 — pacote pronto (.zip)

1. Extraia `Winzapp-0.2.0-win-x64.zip` em qualquer pasta (ex.: `Documentos\Winzapp`).
2. Execute `Winzapp.exe`. Não precisa instalar.
3. Na aba **Pessoal**, escaneie o QR code com o WhatsApp do celular
   (Aparelhos conectados → Conectar um aparelho).
4. Troque para a aba **Business** (`Ctrl+2`) e escaneie com o WhatsApp Business.

> O Windows pode mostrar um aviso do SmartScreen ("O Windows protegeu o computador")
> porque o executável não tem assinatura digital. Clique em **Mais informações →
> Executar assim mesmo**. Isso é esperado em app sem certificado de assinatura.

### Ícone na barra de tarefas: use o build do GitHub Actions

Se você fixar o Winzapp na barra de tarefas e o ícone virar o do Electron,
o pacote foi gerado a partir do Linux. Nesse build o `Winzapp.exe` sai sem
ícone embutido (`signAndEditExecutable=false`, porque embutir ícone e
metadados no executável exige ferramenta do Windows): a janela e a bandeja
mostram o ícone certo do Winzapp, mas o Windows usa o ícone do arquivo
`.exe` para o item fixado, e esse é o padrão do Electron.

A correção é usar um pacote compilado no Windows, onde o ícone é embutido
no executável:

- **GitHub Actions (recomendado)**: o workflow
  `.github/workflows/build-windows.yml` compila em `windows-latest` com
  `signAndEditExecutable=true`. Para baixar: aba **Actions** do repositório
  → execução **Build Windows** → artifact **Winzapp-windows** (o `.zip`
  dentro dele). Em versões marcadas com tag `v*`, o mesmo `.zip` também
  fica anexado à **Release** correspondente.
- **No seu próprio Windows**: `build-windows.bat` (opção 2 abaixo) também
  embute o ícone certo.

Depois de trocar pelo pacote novo, desfixe o ícone antigo da barra de
tarefas e fixe de novo a partir do `Winzapp.exe` novo, para o Windows não
reaproveitar o atalho com o ícone do Electron.

### Opção 2 — compilar no seu Windows (um comando)

Pré-requisito: [Node.js LTS](https://nodejs.org) instalado.

Dê dois cliques em **`build-windows.bat`** ou rode no terminal, dentro da pasta do projeto:

```bat
npm install && npm run dist
```

O pacote sai em `dist\Winzapp-0.2.0-win-x64.zip`.

Para rodar direto do código, sem empacotar:

```bat
npm install
npm start
```

## Limitações honestas

- **É uma casca sobre o WhatsApp Web**, não um cliente nativo. Por dentro é o
  Chromium (Electron) carregando `https://web.whatsapp.com`. Ele é mais leve e
  prático que o app oficial do Windows para este uso, mas consome memória de
  navegador (duas contas abertas = duas sessões do WhatsApp Web).
- **Precisa do celular conectado**, como qualquer uso do WhatsApp Web: o aparelho
  principal precisa estar com internet e a sessão de "aparelhos conectados" ativa.
  Se você desconectar pelo celular, terá de escanear o QR de novo.
- **Chamadas de voz/vídeo** dependem do que o WhatsApp Web oferece no Chromium;
  podem funcionar de forma limitada ou nem aparecer, conforme a conta e o navegador.
  Para chamada, o celular ou o app oficial continuam sendo o caminho confiável.
- **Notificações** dependem das permissões do Windows e das configurações de
  notificação dentro do próprio WhatsApp Web.
- Sem assinatura digital: aviso do SmartScreen na primeira execução (ver acima).
- O `.zip` gerado a partir do Linux (sem wine) traz o `Winzapp.exe` com o ícone
  padrão do Electron no arquivo, e é esse ícone que aparece ao fixar na barra
  de tarefas. Use o pacote do GitHub Actions ou compile pelo
  `build-windows.bat` no Windows para ter o ícone do Winzapp embutido
  (ver "Ícone na barra de tarefas" acima).
- Atualizações são manuais: baixar/compilar a versão nova e substituir a pasta.
  As sessões das contas ficam em `%APPDATA%\Winzapp` e sobrevivem à troca do executável.

## Segurança e termos de uso

- **Não usa API não oficial** nem biblioteca que conecte direto no protocolo do WhatsApp.
  Não automatiza envio, não lê mensagens, não guarda conversas fora do WhatsApp Web.
- O risco de bloqueio é o mesmo do uso normal do WhatsApp Web no navegador:
  é o site oficial, com login por QR code, do mesmo jeito que no Chrome/Edge.
- O ícone é um balão de conversa genérico desenhado por código; não usa o logotipo
  oficial do WhatsApp. Winzapp não é afiliado à Meta/WhatsApp.

## Estrutura do projeto

```
winzapp/
├── .github/workflows/
│   └── build-windows.yml  # build no Windows (ícone embutido) + Release em tag
├── build-windows.bat      # compila o .zip no Windows com um clique
├── package.json           # scripts e configuração do electron-builder
├── build/
│   ├── icon.png           # ícone (janela/bandeja)
│   └── icon.ico           # ícone do executável Windows
├── src/
│   ├── main.js            # processo principal: janela, contas, bandeja, atalhos
│   ├── preload.js         # ponte segura entre barra superior e processo principal
│   ├── index.html         # barra superior com as abas e a engrenagem
│   ├── styles.css
│   ├── renderer.js
│   ├── settings.html      # janela de configurações
│   ├── settings.css
│   └── settings.js
└── tools/
    ├── generate-icon.js   # gera o ícone genérico (só Node, usado no build)
    └── generate-icon.py   # alternativa em Python (requer Pillow)
```

## Atalhos

| Atalho | Ação |
|---|---|
| `Ctrl+1` | Conta Pessoal |
| `Ctrl+2` | Conta Business |
| Botão lateral voltar do mouse | Conta Pessoal |
| Botão lateral avançar do mouse | Conta Business |
| Clique na aba | Trocar de conta |
| Atalho global (opcional, sem padrão) | Mostrar/ocultar a janela; configurar na engrenagem |
| `Ctrl` + `+` / `-` | Zoom da conta atual |
| `Ctrl+0` | Zoom padrão (100%) |
| `Ctrl+Shift+R` | Recarregar a conta atual |
