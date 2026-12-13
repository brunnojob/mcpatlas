import type { AuditCode } from './lib/mcp-auditor'
import type { Note } from './lib/mcp-translator'

export const dictionary = {
  en: {
    cliCommands: 'CLI commands',
    workspace: 'Workspace', library: 'Library', translator: 'Translator', audit: 'Security audit', topology: 'Topology map', scaffold: 'Server scaffold',
    workspaces: 'Workspaces', history: 'Audit history', profiles: 'Agent profiles', local: 'Local-first', privacy: 'Data stays in your browser', backup: 'Backup', importBackup: 'Import backup', exportBackup: 'Export backup',
    intro: 'Convert, inspect, and secure MCP configurations across clients.', source: 'Source config', output: 'Converted output', upload: 'Upload', copy: 'Copy', swap: 'Swap source and target',
    auto: 'Auto-detect', detected: 'Detected', ambiguous: 'Shared JSON format. Choose a client to override.', diff: 'Show diff', hideDiff: 'Hide diff', targetPath: 'Destination', noOutput: 'Enter a valid configuration to see converted output.',
    security: 'Security audit', realTime: 'Live', score: 'Health score', critical: 'Critical', warnings: 'Warnings', sanitize: '1-Click Sanitize', auditDetails: 'View full audit', safe: 'Safe', secretExposed: 'Secret exposed', warning: 'Warning',
    starters: 'Example workspaces', starterIntro: 'Load a ready-to-edit configuration.', load: 'Load workspace', servers: 'servers', secretDemo: 'Secret demo', localStdio: 'Local stdio',
    translated: 'Conversion notes', compact: 'Foreign clients may interpret some settings differently.', saved: 'Saved locally', fallback: 'Saved in localStorage', memory: 'Storage unavailable', loading: 'Loading local workspace…',
    newWorkspace: 'New workspace', rename: 'Rename', delete: 'Delete', open: 'Open', configuration: 'MCP configuration', plain: 'Plain text', line: 'Line', column: 'Column', copied: 'Copied to clipboard.', copyFailed: 'Clipboard unavailable. Select and copy the text manually.',
    loaded: 'Workspace loaded.', imported: 'Backup imported.', badBackup: 'Choose a valid MCPAtlas JSON backup.', readError: 'The file could not be read.', sanitizationDone: 'Secret values replaced.', backupNotice: 'Backups include all workspaces, history, profiles, and any secret values they contain.',
    auditIntro: 'Review findings, locate the affected fields, and replace inline secrets.', noIssues: 'No findings in this configuration.', recorded: 'Audit snapshot saved.', record: 'Save audit snapshot', snapshots: 'Saved audit snapshots', historyIntro: 'Reopen previous configurations and their health scores.', noHistory: 'No snapshots yet.', viewSource: 'Go to source',
    topologyIntro: 'Inspect the servers and permissions connected to your agent.', noServers: 'Add servers in Translator to build your map.', inspector: 'Server inspector', selectNode: 'Select a server to inspect its configuration.', env: 'Environment variables', requiredEnv: 'Required variables', tools: 'Declared tools and permissions',
    none: 'None declared', disabled: 'Disabled', enabled: 'Enabled', enable: 'Enable', disable: 'Disable', saveEnv: 'Save variables', copyServer: 'Copy server', envHelp: 'Enter one NAME=value pair per line.', invalidEnv: 'Use unique variable names and one NAME=value pair per line.', envSaved: 'Environment variables updated.',
    profileIntro: 'Save a client as a reusable agent profile.', profileName: 'Profile name', addProfile: 'Add profile', useProfile: 'Use in workspace', noProfiles: 'No agent profiles yet.', profileSaved: 'Profile saved.',
    workspaceIntro: 'Manage your browser-local configurations.', workspaceName: 'Workspace name', untitled: 'Untitled workspace', cancel: 'Cancel', save: 'Save', close: 'Close', confirmDelete: 'Delete this saved item?', confirmImport: 'Replace the current local data with this backup?',
    scaffoldLanguage: 'Server language', scaffoldInterpreter: 'Python interpreter path', scaffoldPythonHelp: 'Extract the project, create a virtual environment, and install the requirements before adding the client config.',
    scaffoldIntro: 'Generate a TypeScript or Python MCP server with a single stdio tool.', serverName: 'Server package name', toolName: 'Tool name', invalidScaffold: 'Use lowercase letters, numbers, and hyphens. Start with a letter.', scaffoldFiles: 'Generated files', download: 'Download project', targetConfig: 'Client config', scaffoldPath: 'Absolute path to the generated server', scaffoldHelp: 'Extract the project, run npm install and npm run build, then add the client config.', unsupported: 'Client-specific settings require review.', menu: 'Toggle navigation',
    invalidConversion: 'Fix the source errors to enable a valid conversion.', noTools: 'No tools declared', restore: 'Restore as workspace', extensions: 'JSON, JSONC, TOML, or YAML',
  },
  pt: {
    cliCommands: 'Comandos da CLI',
    workspace: 'Área de trabalho', library: 'Biblioteca', translator: 'Tradutor', audit: 'Auditoria de segurança', topology: 'Mapa de topologia', scaffold: 'Gerador de servidor',
    workspaces: 'Workspaces', history: 'Histórico de auditoria', profiles: 'Perfis de agente', local: 'Local-first', privacy: 'Os dados ficam no seu navegador', backup: 'Backup', importBackup: 'Importar backup', exportBackup: 'Exportar backup',
    intro: 'Converta, inspecione e proteja configurações MCP entre clientes.', source: 'Configuração de origem', output: 'Resultado da conversão', upload: 'Enviar', copy: 'Copiar', swap: 'Inverter origem e destino',
    auto: 'Detectar automaticamente', detected: 'Detectado', ambiguous: 'Formato JSON compartilhado. Selecione o cliente para confirmar.', diff: 'Mostrar diff', hideDiff: 'Ocultar diff', targetPath: 'Destino', noOutput: 'Insira uma configuração válida para ver o resultado.',
    security: 'Auditoria de segurança', realTime: 'Ao vivo', score: 'Índice de saúde', critical: 'Críticos', warnings: 'Avisos', sanitize: 'Sanitizar em 1 clique', auditDetails: 'Ver auditoria completa', safe: 'Seguro', secretExposed: 'Segredo exposto', warning: 'Atenção',
    starters: 'Workspaces de exemplo', starterIntro: 'Carregue uma configuração pronta para editar.', load: 'Carregar workspace', servers: 'servidores', secretDemo: 'Segredo de demonstração', localStdio: 'Stdio local',
    translated: 'Notas da conversão', compact: 'Outros clientes podem interpretar algumas opções de forma diferente.', saved: 'Salvo localmente', fallback: 'Salvo no localStorage', memory: 'Armazenamento indisponível', loading: 'Carregando workspace local…',
    newWorkspace: 'Novo workspace', rename: 'Renomear', delete: 'Excluir', open: 'Abrir', configuration: 'Configuração MCP', plain: 'Texto simples', line: 'Linha', column: 'Coluna', copied: 'Copiado para a área de transferência.', copyFailed: 'Área de transferência indisponível. Selecione e copie o texto manualmente.',
    loaded: 'Workspace carregado.', imported: 'Backup importado.', badBackup: 'Selecione um backup JSON válido do MCPAtlas.', readError: 'Não foi possível ler o arquivo.', sanitizationDone: 'Valores secretos substituídos.', backupNotice: 'Os backups incluem workspaces, históricos, perfis e quaisquer valores secretos presentes nesses dados.',
    auditIntro: 'Revise os avisos, localize os campos afetados e substitua os segredos no texto.', noIssues: 'Nenhum problema encontrado nesta configuração.', recorded: 'Instantâneo da auditoria salvo.', record: 'Salvar instantâneo da auditoria', snapshots: 'Auditorias salvas', historyIntro: 'Reabra configurações anteriores e seus índices de saúde.', noHistory: 'Ainda não há auditorias salvas.', viewSource: 'Ver na origem',
    topologyIntro: 'Inspecione servidores e permissões conectados ao seu agente.', noServers: 'Adicione servidores no Tradutor para montar o mapa.', inspector: 'Inspetor de servidor', selectNode: 'Selecione um servidor para inspecionar sua configuração.', env: 'Variáveis de ambiente', requiredEnv: 'Variáveis necessárias', tools: 'Ferramentas e permissões declaradas',
    none: 'Nenhuma declarada', disabled: 'Desativado', enabled: 'Ativado', enable: 'Ativar', disable: 'Desativar', saveEnv: 'Salvar variáveis', copyServer: 'Copiar servidor', envHelp: 'Use um par NOME=valor por linha.', invalidEnv: 'Use nomes únicos e um par NOME=valor por linha.', envSaved: 'Variáveis de ambiente atualizadas.',
    profileIntro: 'Salve um cliente como perfil reutilizável.', profileName: 'Nome do perfil', addProfile: 'Adicionar perfil', useProfile: 'Usar no workspace', noProfiles: 'Ainda não há perfis de agente.', profileSaved: 'Perfil salvo.',
    workspaceIntro: 'Gerencie as configurações salvas no navegador.', workspaceName: 'Nome do workspace', untitled: 'Workspace sem título', cancel: 'Cancelar', save: 'Salvar', close: 'Fechar', confirmDelete: 'Excluir este item salvo?', confirmImport: 'Substituir os dados locais pelo conteúdo deste backup?',
    scaffoldLanguage: 'Linguagem do servidor', scaffoldInterpreter: 'Caminho do interpretador Python', scaffoldPythonHelp: 'Extraia o projeto, crie um ambiente virtual e instale as dependências antes de adicionar a configuração ao cliente.',
    scaffoldIntro: 'Gere um servidor MCP em TypeScript ou Python com uma ferramenta stdio.', serverName: 'Nome do pacote do servidor', toolName: 'Nome da ferramenta', invalidScaffold: 'Use letras minúsculas, números e hífens. Comece com uma letra.', scaffoldFiles: 'Arquivos gerados', download: 'Baixar projeto', targetConfig: 'Configuração do cliente', scaffoldPath: 'Caminho absoluto do servidor gerado', scaffoldHelp: 'Extraia o projeto, execute npm install e npm run build e adicione a configuração ao cliente.', unsupported: 'Revise as opções específicas do cliente.', menu: 'Alternar navegação',
    invalidConversion: 'Corrija os erros na origem para gerar uma conversão válida.', noTools: 'Nenhuma ferramenta declarada', restore: 'Restaurar como workspace', extensions: 'JSON, JSONC, TOML ou YAML',
  },
} as const

export type Language = keyof typeof dictionary
export type Messages = (typeof dictionary)[Language]

export const findingText: Record<AuditCode, [string, string, string, string]> = {
  secret: ['Hardcoded secret', 'Segredo no texto', 'Replace the literal with a secret reference.', 'Substitua o valor literal por uma referência.'],
  unpinned: ['Unpinned npx package', 'Pacote npx sem versão fixa', 'Pin the package to an exact version before using npx -y.', 'Fixe uma versão exata antes de usar npx -y.'],
  relative: ['Relative executable path', 'Caminho relativo do executável', 'Use an absolute path to a trusted executable and project scope.', 'Use um caminho absoluto para um executável e um diretório de confiança.'],
  permissions: ['Unrestricted permissions', 'Permissões irrestritas', 'Limit automatic approval to the tools and permissions you need.', 'Limite a aprovação automática às ferramentas e permissões necessárias.'],
  http: ['Unencrypted endpoint', 'Endpoint sem criptografia', 'Use HTTPS for endpoints outside loopback.', 'Use HTTPS em endpoints fora da interface de loopback.'],
  shell: ['Shell execution risk', 'Risco de execução em shell', 'Run a trusted executable directly and pass arguments separately.', 'Execute um binário confiável diretamente e passe argumentos separados.'],
  syntax: ['Invalid configuration syntax', 'Sintaxe de configuração inválida', 'Correct the JSONC or TOML syntax at the indicated location.', 'Corrija a sintaxe JSONC ou TOML na posição indicada.'],
  root: ['Invalid configuration root', 'Raiz de configuração inválida', 'Use the expected root key with an object of named servers.', 'Use a chave raiz esperada com um objeto de servidores nomeados.'],
  server: ['Invalid server entry', 'Entrada de servidor inválida', 'Set the server entry to an object with transport settings.', 'Use um objeto com as opções de transporte.'],
  command: ['Missing stdio command', 'Comando stdio ausente', 'Add a non-empty command for the stdio transport.', 'Adicione um comando não vazio para o transporte stdio.'],
  url: ['Missing or invalid URL', 'URL ausente ou inválida', 'Add a complete HTTP or HTTPS URL for this transport.', 'Adicione uma URL HTTP ou HTTPS completa para este transporte.'],
  transport: ['Conflicting or unsupported transport', 'Transporte incompatível ou não suportado', 'Choose stdio with command or HTTP/SSE with URL.', 'Use stdio com comando ou HTTP/SSE com URL.'],
  field: ['Invalid field type', 'Tipo de campo inválido', 'Check the expected data type for this client field.', 'Verifique o tipo de dado esperado para esse campo.'],
  'credential-url': ['Credentials in endpoint URL', 'Credenciais na URL do endpoint', 'Move URL credentials to a supported secret-backed auth header.', 'Mova as credenciais da URL para um cabeçalho de autenticação com referência a segredo.'],
}
export const noteText: Record<Note['code'], [string, string]> = {
  root: ['Root key renamed', 'Chave raiz renomeada'],
  yaml: ['Converted Continue YAML', 'Conversão de YAML do Continue'],
  toml: ['Switched between JSON and TOML', 'Conversão entre JSON e TOML'],
  inputs: ['Secret references use VS Code inputs', 'Referências usam inputs do VS Code'],
  desktop: ['Claude Desktop requires a compatible remote connector or stdio bridge for remote servers.', 'O Claude Desktop exige conector remoto compatível ou ponte stdio para servidores remotos.'],
  sse: ['Codex expects Streamable HTTP. Verify the endpoint supports it.', 'O Codex usa HTTP com streaming. Verifique se o endpoint é compatível.'],
  permissions: ['Review tool permissions manually in the target client.', 'Revise as permissões de ferramentas no cliente de destino.'],
  disabled: ['Disabled server omitted because the target has no portable disabled setting.', 'Servidor desativado omitido porque o destino não tem opção de desativação portátil.'],
  placeholders: ['Verify how this client resolves placeholders before using this output.', 'Verifique como o cliente resolve os placeholders antes de usar o resultado.'],
  fields: ['Client-specific fields omitted', 'Campos específicos do cliente omitidos'],
}
