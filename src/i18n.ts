/**
 * Resume-panel copy. The system language picks pt-BR, es, or en.
 */

import { execFileSync } from 'child_process';

export type Lang = 'pt' | 'es' | 'en';

export function systemLang(): Lang {
  let raw = '';
  if (process.platform === 'darwin') {
    try {
      const out = execFileSync('defaults', ['read', '-g', 'AppleLanguages'], {
        encoding: 'utf8',
        timeout: 2000,
      });
      const match = out.match(/[A-Za-z]{2}(?:-[A-Za-z]{2})?/);
      if (match) raw = match[0];
    } catch {
      raw = '';
    }
  }
  if (!raw) {
    raw = process.env['LC_ALL'] || process.env['LC_MESSAGES'] || process.env['LANG'] || '';
  }
  if (!raw) {
    try {
      raw = Intl.DateTimeFormat().resolvedOptions().locale || '';
    } catch {
      raw = '';
    }
  }
  const tag = raw.toLowerCase();
  if (tag.startsWith('pt')) return 'pt';
  if (tag.startsWith('es')) return 'es';
  return 'en';
}

export interface ResumeCopy {
  tagline: string;
  ready: (name: string) => string;
  updates: (n: number) => string;
  updatesBadge: (n: number) => string;
  upToDate: string;
  ask: string;
  launchAsk: string;
  update: (n: number) => string;
  open: (product: string) => string;
  reconfig: string;
  exit: string;
  sessions: string;
  sessionsHint: string;
  newSession: string;
  untitled: string;
  noSessions: string;
  activeNow: (n: number) => string;
  applying: string;
  oneSkill: string;
  manySkills: (n: number) => string;
  projectUpdated: string;
  loadFailed: (n: number) => string;
  updatedTitle: string;
  nothingNew: string;
  sessionNow: string;
  sessionMeta: (started: string, active: string) => string;
  sessionLast: string;
  staleAsk: string;
  noAgent: string;
  ended: (product: string) => string;
  failed: (product: string) => string;
  reconfiguring: string;
  back: string;
  openAnyway: string;
  stackAsk: string;
  frameworkAsk: string;
  appAsk: string;
  databaseAsk: string;
  frontendAsk: string;
  prelineAsk: string;
  prelineYes: string;
  prelineNo: string;
  prelineDetect: string;
  standardsAsk: string;
  standardsUse: string;
  standardsDefaults: string;
  confirmAsk: string;
  confirmYes: string;
  mcpAsk: string;
  readyVibe: string;
  sumStack: string;
  sumFramework: string;
  sumDatabase: string;
  sumFrontend: string;
  sumPreline: string;
  sumStandards: string;
  sumMcp: string;
  sumTitle: string;
  wizardTitle: (name: string) => string;
}

const PT: ResumeCopy = {
  tagline: 'fluxo para o seu stack',
  ready: (name) => `Projeto pronto: ${name}`,
  updates: (n) =>
    n === 1
      ? '1 atualização pronta — aplica ao abrir um agente.'
      : `${n} atualizações prontas — aplicam ao abrir um agente.`,
  updatesBadge: (n) => (n === 1 ? '1 atualização' : `${n} atualizações`),
  upToDate: 'Tudo em dia',
  ask: 'O que você quer fazer?',
  launchAsk: 'Abrir:',
  update: (n) => (n > 0 ? `Atualizar o projeto (${n})` : 'Atualizar o projeto'),
  open: (product) => `Abrir ${product}`,
  reconfig: 'Configurar de novo',
  exit: 'Sair',
  sessions: 'Escolha a sessão (mais recentes primeiro)',
  sessionsHint: '↑↓ navegar · Enter abrir',
  newSession: 'Nova sessão',
  untitled: 'Sem nome',
  noSessions: 'Nenhuma sessão anterior neste projeto.',
  activeNow: (n) => (n === 1 ? '1 ativa agora' : `${n} ativas agora`),
  applying: 'Aplicando atualizações…',
  oneSkill: '1 skill atualizada.',
  manySkills: (n) => `${n} skills atualizadas.`,
  projectUpdated: 'Projeto atualizado.',
  loadFailed: (n) => (n === 1 ? '1 atualização falhou.' : `${n} atualizações falharam.`),
  updatedTitle: 'O que entrou',
  nothingNew: 'Nada mudou.',
  sessionNow: 'começa agora',
  sessionMeta: (started, active) => `começou ${started} · ativo ${active}`,
  sessionLast: 'último',
  staleAsk: 'Esta cópia está atrás da publicada. Abrir mesmo assim?',
  noAgent: 'Nenhum agente instalado neste computador.',
  ended: (product) => `A sessão do ${product} terminou.`,
  failed: (product) => `Não foi possível abrir o ${product}.`,
  reconfiguring: 'Configurando de novo…',
  back: 'Voltar',
  openAnyway: 'Abrir mesmo assim',
  stackAsk: 'Qual é o stack?',
  frameworkAsk: 'Qual é o framework?',
  appAsk: 'Qual é o app?',
  databaseAsk: 'Onde ficam os dados?',
  frontendAsk: 'Tem interface web?',
  prelineAsk: 'Usar o Preline?',
  prelineYes: 'Sim',
  prelineNo: 'Não',
  prelineDetect: 'Ver o que o projeto já usa',
  standardsAsk: 'Seguir os padrões deste projeto?',
  standardsUse: 'Usar os padrões daqui',
  standardsDefaults: 'Usar os padrões do pacote',
  confirmAsk: 'Pode criar?',
  confirmYes: 'Criar',
  mcpAsk: 'Quais conexões ligar? Espaço marca. Marque Voltar para voltar.',
  readyVibe: 'Pronto.',
  sumStack: 'Stack',
  sumFramework: 'Framework',
  sumDatabase: 'Dados',
  sumFrontend: 'Interface',
  sumPreline: 'Preline',
  sumStandards: 'Padrões',
  sumMcp: 'Conexões',
  sumTitle: 'Confere a configuração',
  wizardTitle: (name) => `Configurar ${name}`,
};

const ES: ResumeCopy = {
  tagline: 'flujo para tu stack',
  ready: (name) => `Proyecto listo: ${name}`,
  updates: (n) =>
    n === 1
      ? '1 actualización lista — se aplica al abrir un agente.'
      : `${n} actualizaciones listas — se aplican al abrir un agente.`,
  updatesBadge: (n) => (n === 1 ? '1 actualización' : `${n} actualizaciones`),
  upToDate: 'Al día',
  ask: '¿Qué quieres hacer?',
  launchAsk: 'Abrir:',
  update: (n) => (n > 0 ? `Actualizar el proyecto (${n})` : 'Actualizar el proyecto'),
  open: (product) => `Abrir ${product}`,
  reconfig: 'Configurar de nuevo',
  exit: 'Salir',
  sessions: 'Elige la sesión (más recientes primero)',
  sessionsHint: '↑↓ navegar · Enter abrir',
  newSession: 'Sesión nueva',
  untitled: 'Sin nombre',
  noSessions: 'No hay sesiones anteriores en este proyecto.',
  activeNow: (n) => (n === 1 ? '1 activa ahora' : `${n} activas ahora`),
  applying: 'Aplicando actualizaciones…',
  oneSkill: '1 skill actualizada.',
  manySkills: (n) => `${n} skills actualizadas.`,
  projectUpdated: 'Proyecto actualizado.',
  loadFailed: (n) => (n === 1 ? '1 actualización falló.' : `${n} actualizaciones fallaron.`),
  updatedTitle: 'Qué entró',
  nothingNew: 'Nada cambió.',
  sessionNow: 'empieza ahora',
  sessionMeta: (started, active) => `empezó ${started} · activo ${active}`,
  sessionLast: 'último',
  staleAsk: 'Esta copia va detrás de la publicada. ¿Abrir igual?',
  noAgent: 'No hay ningún agente instalado en este equipo.',
  ended: (product) => `La sesión de ${product} terminó.`,
  failed: (product) => `No se pudo abrir ${product}.`,
  reconfiguring: 'Configurando de nuevo…',
  back: 'Volver',
  openAnyway: 'Abrir igual',
  stackAsk: '¿Cuál es el stack?',
  frameworkAsk: '¿Cuál es el framework?',
  appAsk: '¿Cuál es la app?',
  databaseAsk: '¿Dónde viven los datos?',
  frontendAsk: '¿Hay interfaz web?',
  prelineAsk: '¿Usar Preline?',
  prelineYes: 'Sí',
  prelineNo: 'No',
  prelineDetect: 'Ver lo que el proyecto ya usa',
  standardsAsk: '¿Seguir los patrones de este proyecto?',
  standardsUse: 'Usar los de aquí',
  standardsDefaults: 'Usar los del paquete',
  confirmAsk: '¿Puedo crear?',
  confirmYes: 'Crear',
  mcpAsk: '¿Qué conexiones activo? Espacio marca. Marca Volver para regresar.',
  readyVibe: 'Listo.',
  sumStack: 'Stack',
  sumFramework: 'Framework',
  sumDatabase: 'Datos',
  sumFrontend: 'Interfaz',
  sumPreline: 'Preline',
  sumStandards: 'Patrones',
  sumMcp: 'Conexiones',
  sumTitle: 'Revisa la configuración',
  wizardTitle: (name) => `Configurar ${name}`,
};

const EN: ResumeCopy = {
  tagline: 'workflow for your stack',
  ready: (name) => `Project ready: ${name}`,
  updates: (n) =>
    n === 1
      ? '1 update waiting — applies when you open an agent.'
      : `${n} updates waiting — apply when you open an agent.`,
  updatesBadge: (n) => (n === 1 ? '1 update' : `${n} updates`),
  upToDate: 'Up to date',
  ask: 'What do you want to do?',
  launchAsk: 'Open:',
  update: (n) => (n > 0 ? `Update project (${n})` : 'Update project'),
  open: (product) => `Open ${product}`,
  reconfig: 'Set up again',
  exit: 'Exit',
  sessions: 'Select a session (most recent first)',
  sessionsHint: '↑↓ navigate · Enter open',
  newSession: 'New session',
  untitled: 'Untitled',
  noSessions: 'No earlier sessions in this project.',
  activeNow: (n) => (n === 1 ? '1 active now' : `${n} active now`),
  applying: 'Applying updates…',
  oneSkill: '1 skill updated.',
  manySkills: (n) => `${n} skills updated.`,
  projectUpdated: 'Project updated.',
  loadFailed: (n) => (n === 1 ? '1 update failed.' : `${n} updates failed.`),
  updatedTitle: 'What changed',
  nothingNew: 'Nothing changed.',
  sessionNow: 'starts now',
  sessionMeta: (started, active) => `started ${started} · active ${active}`,
  sessionLast: 'last',
  staleAsk: 'This copy is behind the published one. Open anyway?',
  noAgent: 'No agent is installed on this machine.',
  ended: (product) => `The ${product} session ended.`,
  failed: (product) => `Could not open ${product}.`,
  reconfiguring: 'Setting up again…',
  back: 'Back',
  openAnyway: 'Open anyway',
  stackAsk: 'Which stack?',
  frameworkAsk: 'Which framework?',
  appAsk: 'Which app?',
  databaseAsk: 'Where does the data live?',
  frontendAsk: 'Web UI?',
  prelineAsk: 'Use Preline?',
  prelineYes: 'Yes',
  prelineNo: 'No',
  prelineDetect: 'Match what this repo already uses',
  standardsAsk: 'Follow the standards already in this project?',
  standardsUse: 'Use this repo',
  standardsDefaults: 'Use the package defaults',
  confirmAsk: 'Create this setup?',
  confirmYes: 'Create',
  mcpAsk: 'Which connections? Space toggles. Mark Back to go back.',
  readyVibe: 'Ready.',
  sumStack: 'Stack',
  sumFramework: 'Framework',
  sumDatabase: 'Data',
  sumFrontend: 'Interface',
  sumPreline: 'Preline',
  sumStandards: 'Standards',
  sumMcp: 'Connections',
  sumTitle: 'Review setup',
  wizardTitle: (name) => `Configure ${name}`,
};

export const BACK = '__back__';

export function messages(lang: Lang): ResumeCopy {
  if (lang === 'pt') return PT;
  if (lang === 'es') return ES;
  return EN;
}

export function localeTag(lang: Lang): string {
  if (lang === 'pt') return 'pt-BR';
  if (lang === 'es') return 'es';
  return 'en';
}

/** Short relative time. The session id stays out of the label. */
export function relativeTime(at: number, lang: Lang): string {
  const rtf = new Intl.RelativeTimeFormat(localeTag(lang), { numeric: 'auto' });
  const min = Math.round((Date.now() - at) / 60000);
  if (Math.abs(min) < 60) return rtf.format(-min, 'minute');
  const hr = Math.round(min / 60);
  if (Math.abs(hr) < 36) return rtf.format(-hr, 'hour');
  return rtf.format(-Math.round(hr / 24), 'day');
}

/** Compact fixed-feel age token for columnar session picker (`now`, `2m`, `3h`, `10d`). */
export function shortAge(at: number, lang: Lang): string {
  const diffSec = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (diffSec < 60) return lang === 'pt' ? 'agora' : lang === 'es' ? 'ahora' : 'now';
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.round(min / 60);
  if (hr < 36) return `${hr}h`;
  const days = Math.round(hr / 24);
  return `${days}d`;
}
