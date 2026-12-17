# Freefall for Windows (Desktop GUI)

Versão desktop completa para Windows 10/11 do [Freefall](https://github.com/walidboulanouar/freefall), com paridade visual e funcional com o app do macOS:

- **Onboarding em 7 passos** (`540 × 470` / `540 × 540` no passo de modelos):
  1. **Let Freefall hear you** (Microfone + `ms-settings:privacy-microphone`)
  2. **Let Freefall see your screen** (`Windows.Graphics.Capture` + `ms-settings:privacy-graphics`)
  3. **Let Freefall use your apps** (UI Automation + `ms-settings:easeofaccess`)
  4. **Pick a model** (OpenRouter, OpenAI, Anthropic, Gemini, DeepSeek, Local/Ollama, ChatGPT plan via Codex CLI, Demo) com armazenamento seguro no **Windows Credential Manager**
  5. **What Freefall sends** (consentimento explícito + modo privado para um único app)
  6. **Try a dry run** (teste real sem clicar nada + comando instantâneo `"scroll down"`)
  7. **Say hi** (atalho `Ctrl + Space` em qualquer aplicativo)
- **Overlay transparente clicável seletivamente**:
  - Mascote animado **Drop** (`DropBuddy`) com anéis de áudio ao vivo, shimmer de pensamento e bolha de fala
  - Pílula de **onda sonora + transcrição ao vivo** ao lado do Drop
  - **ConfirmPill** com anel regressivo de confirmação + proteção anti-spoof de `500 ms`
  - Camada de desenho (`rect`, `circle`, `highlight`, `step`, `note`) e `AnswerCard` com cópia rápida
  - Oculto da captura de tela via `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)` quando "Let the model see Freefall" está desligado
- **Bandeja do sistema (System Tray) + Command Box (`360 px`)**: modo Live, seletor de modo (`Dry-run`, `Guide`, `Background`, `Drive`), campo de voz/texto, tarefas ativas e recentes
- **Settings (`700 × 520`, 7 abas)**: General, Voice (Windows SAPI + microfones + modelos locais), Models, Safety, Shortcuts, Privacy (Memory, App Notes, Permissões) e About
- **History (`780 × 520`)**: agrupado por Today / Yesterday / Earlier com barras dos 6 relógios (`See`, `Send`, `Think`, `Act`, `App`, `Check`)

## Desenvolvimento no Windows

Pré-requisitos no Windows 10/11:
- Rust 1.85+ (`rustup` com `x86_64-pc-windows-msvc`)
- Node.js 20+
- WebView2 Runtime (já incluído no Windows 11 e na maioria dos Windows 10)
- Python 3.12 ou 3.13 (para rodar o brain Python `src/freefall`)

```powershell
cd windows-app
npm install
npm run tauri dev
```

## Gerar instalador (.exe / .msi) no Windows

```powershell
pwsh windows-app/scripts/build-windows-app.ps1
```

## Pré-visualização rápida da interface no navegador (qualquer OS)

```bash
cd windows-app
npm install
npm run dev
# Abra http://localhost:5173
```
