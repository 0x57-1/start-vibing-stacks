/**
 * First-run questions. Every step under the stack has Back.
 */

import inquirer from 'inquirer';
import chalk from 'chalk';
import * as ui from './ui.js';
import { BACK, messages, type Lang } from './i18n.js';
import {
  detectProject,
  detectPhpFramework,
  detectNodeFramework,
  detectPythonFramework,
  detectReactNativeFramework,
  detectRustFramework,
  detectFrontend,
  detectTauriWebSkillsDir,
} from './detector.js';
import { autoInstall, installComposer, installClaudeCode } from './installer.js';
import { loadStackConfig, setupProject } from './setup.js';
import { selectMcpServers, installMcpServers } from './mcp.js';
import { scanProjectStandards } from './scanner.js';
import type { ProjectConfig, StackConfig, StandardsReview } from './types.js';
import { detectPreline, hasGlobalPrelineCorpus } from './targets/project-ui.js';

const STACKS = [
  { id: 'php', name: 'PHP 8.3+ (Laravel SPA + API)', icon: '🐘' },
  { id: 'nodejs', name: 'Node.js / TypeScript (Next.js 16, Fastify)', icon: '📦' },
  { id: 'python', name: 'Python 3.13+ (FastAPI, Django 6, Scripts)', icon: '🐍' },
  { id: 'rust', name: 'Rust Native (Cargo Workspace, Tokio, Axum, Tauri v2, Ratatui)', icon: '🦀' },
  { id: 'react-native', name: 'React Native / Expo SDK 58', icon: '📱' },
  { id: 'ios', name: 'iOS Native (SwiftUI + UIKit + Simulator + App Attest)', icon: '📲' },
  { id: 'android', name: 'Android Native (Kotlin + Jetpack Compose + Play Integrity)', icon: '🤖' },
  { id: 'macos', name: 'macOS (SwiftUI + AppKit / UIKit + Metal 4)', icon: '🍎' },
];

type Step = 'stack' | 'framework' | 'database' | 'frontend' | 'preline' | 'mcp' | 'standards' | 'confirm';

export async function runWizard(opts: {
  projectDir: string;
  projectName: string;
  lang: Lang;
  canBack: boolean;
  force: boolean;
  noClaude: boolean;
  noMcp: boolean;
  noInstall: boolean;
}): Promise<'done' | 'back' | 'exit'> {
  const copy = messages(opts.lang);
  const detection = detectProject(opts.projectDir);
  const scanResults = scanProjectStandards(opts.projectDir);
  const hasStandards = scanResults.patterns.length > 0;

  let step: Step = 'stack';
  const history: Step[] = [];
  let stackId = detection.stacks[0]?.id || 'php';
  let framework = '';
  let database = '';
  let frontend = '';
  let prelineMoon: boolean | undefined;
  let selectedMcps: string[] = [];
  let standardsReview: StandardsReview | undefined;
  let stackConfig: StackConfig | null = null;

  const go = (next: Step): Step => {
    history.push(step);
    return next;
  };
  const back = (): Step | null => history.pop() ?? null;

  const ask = async (
    message: string,
    choices: { name: string; value: string }[],
    allowBack: boolean,
    def?: string
  ): Promise<string> => {
    const full: Array<{ name: string; value: string } | InstanceType<typeof inquirer.Separator>> = allowBack
      ? [...choices, new inquirer.Separator(), { name: `↩  ${chalk.dim(copy.back)}`, value: BACK }]
      : choices;
    const { value } = await inquirer.prompt([
      {
        type: 'select',
        name: 'value',
        message,
        default: def,
        loop: false,
        pageSize: Math.min(full.length, 12),
        choices: full,
      },
    ]);
    return value as string;
  };

  while (true) {
    if (step === 'stack') {
      const stackChoices = STACKS.map((s) => ({ name: `${s.icon}  ${s.name}`, value: s.id }));
      if (!opts.canBack) stackChoices.push({ name: `❌  ${copy.exit}`, value: '__exit__' });
      const picked = await ask(copy.stackAsk, stackChoices, opts.canBack, stackId);
      if (picked === '__exit__') return 'exit';
      if (picked === BACK) return 'back';
      stackId = picked;
      stackConfig = loadStackConfig(stackId);
      if (!stackConfig) {
        ui.error(stackId);
        return 'back';
      }
      step = go('framework');
      continue;
    }

    if (!stackConfig) return 'back';

    if (step === 'framework') {
      const detected =
        stackId === 'php'
          ? detectPhpFramework(opts.projectDir)
          : stackId === 'nodejs'
            ? detectNodeFramework(opts.projectDir)
            : stackId === 'python'
              ? detectPythonFramework(opts.projectDir)
              : stackId === 'rust'
                ? detectRustFramework(opts.projectDir)
                : stackId === 'react-native'
                  ? detectReactNativeFramework(opts.projectDir)
                  : null;
      const picked = await ask(
        stackId === 'react-native' ? copy.appAsk : copy.frameworkAsk,
        stackConfig.frameworks.map((f) => ({ name: `${f.icon}  ${f.name}`, value: f.id })),
        true,
        detected || stackConfig.frameworks.find((f) => f.default)?.id
      );
      if (picked === BACK) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      framework = picked;
      step = go('database');
      continue;
    }

    if (step === 'database') {
      const picked = await ask(
        copy.databaseAsk,
        stackConfig.databases.map((d) => ({ name: `${d.icon}  ${d.name}`, value: d.id })),
        true,
        stackConfig.databases.find((d) => d.default)?.id
      );
      if (picked === BACK) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      database = picked;
      step = go('frontend');
      continue;
    }

    if (step === 'frontend') {
      const options = stackConfig.frontendOptions.filter(
        (f) => !f.frameworks || f.frameworks.includes(framework)
      );
      if (options.length <= 1) {
        frontend = options[0]?.id ?? 'none';
        step = webUi(stackId, frontend) ? 'preline' : 'mcp';
        continue;
      }
      const detectedFe = detectFrontend(opts.projectDir, stackId);
      const validDetectedFe =
        detectedFe && options.some((f) => f.id === detectedFe) ? detectedFe : undefined;
      const picked = await ask(
        copy.frontendAsk,
        options.map((f) => ({ name: `${f.icon}  ${f.name}`, value: f.id })),
        true,
        validDetectedFe || options.find((f) => f.default)?.id
      );
      if (picked === BACK) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      frontend = picked;
      step = go(webUi(stackId, frontend) ? 'preline' : 'mcp');
      continue;
    }

    if (step === 'preline') {
      const det = detectPreline(opts.projectDir);
      const globalOk = hasGlobalPrelineCorpus();
      const picked = await ask(
        copy.prelineAsk,
        [
          { name: copy.prelineYes, value: 'yes' },
          { name: copy.prelineNo, value: 'no' },
          { name: copy.prelineDetect, value: 'detect' },
        ],
        true,
        det.used ? 'detect' : globalOk ? 'yes' : 'no'
      );
      if (picked === BACK) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      prelineMoon = picked === 'yes' ? true : picked === 'no' ? false : det.used;
      step = go('mcp');
      continue;
    }

    if (step === 'mcp') {
      if (opts.noMcp) {
        selectedMcps = [];
        step = hasStandards ? 'standards' : 'confirm';
        continue;
      }
      const picked = await selectMcpServers(stackId, database, {
        message: copy.mcpAsk,
        back: copy.back,
        frontend,
      });
      if (picked === 'skip') {
        selectedMcps = [];
        step = hasStandards ? 'standards' : 'confirm';
        continue;
      }
      if (picked === null) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      selectedMcps = picked;
      step = go(hasStandards ? 'standards' : 'confirm');
      continue;
    }

    if (step === 'standards') {
      const picked = await ask(
        copy.standardsAsk,
        [
          { name: `🎯  ${copy.standardsUse}`, value: 'adapt' },
          { name: `📦  ${copy.standardsDefaults}`, value: 'defaults' },
        ],
        true,
        'adapt'
      );
      if (picked === BACK) {
        const prev = back();
        if (prev) step = prev;
        continue;
      }
      const choice = picked === 'defaults' ? 'defaults' : 'adapt';
      scanResults.status = choice === 'adapt' ? 'adapted' : 'defaults';
      scanResults.userChoice = choice;
      standardsReview = scanResults;
      step = go('confirm');
      continue;
    }

    const selectedFramework = stackConfig.frameworks.find((f) => f.id === framework);
    const selectedFrontend = stackConfig.frontendOptions.find((f) => f.id === frontend);
    const resolvedFrontendSkillsDir =
      stackId === 'rust' && frontend === 'tauri-v2'
        ? detectTauriWebSkillsDir(opts.projectDir)
        : selectedFrontend?.skillsDir;
    const config: ProjectConfig = {
      name: opts.projectName,
      stack: stackId,
      framework,
      database,
      frontend,
      prelineMoon,
      frontendSkillsDir: resolvedFrontendSkillsDir,
      frontendBaseSkillsDir: selectedFrontend?.baseSkillsDir,
      deploy: 'github',
      path: opts.projectDir,
      createdAt: new Date().toISOString(),
      skills: [...stackConfig.skills, ...(selectedFramework?.skills ?? [])],
      commands: stackConfig.commands,
      qualityGates: '.claude/config/quality-gates.json',
      cursorRules: detection.hasCursorRules,
      domains: {},
      standardsReview,
    };

    const selectedDatabase = stackConfig.databases.find((d) => d.id === database);
    ui.configSummary(
      {
        [copy.sumStack]: `${stackConfig.icon}  ${stackConfig.name}`,
        [copy.sumFramework]: selectedFramework?.name ?? framework,
        [copy.sumDatabase]: selectedDatabase?.name ?? database,
        [copy.sumFrontend]: selectedFrontend?.name ?? frontend,
        [copy.sumPreline]: prelineLabel(copy, stackId, frontend, prelineMoon),
        [copy.sumStandards]: standardsReview
          ? standardsReview.status === 'adapted'
            ? copy.standardsUse
            : copy.standardsDefaults
          : '—',
        [copy.sumMcp]: selectedMcps.length > 0 ? String(selectedMcps.length) : '—',
      },
      copy.sumTitle
    );

    const picked = await ask(
      copy.confirmAsk,
      [{ name: copy.confirmYes, value: 'yes' }],
      true,
      'yes'
    );
    if (picked === BACK) {
      const prev = back();
      if (prev) step = prev;
      continue;
    }

    if (!opts.noInstall) {
      const reqOk = await autoInstall(stackConfig.requirements);
      if (!reqOk) continue;
      if (stackId === 'php') await installComposer();
    }

    const setupOk = await setupProject(opts.projectDir, config, {
      force: opts.force,
      noClaude: opts.noClaude,
    });
    if (!setupOk) continue;
    if (selectedMcps.length > 0) await installMcpServers(selectedMcps, opts.projectDir);
    if (!opts.noClaude) installClaudeCode();
    console.log('');
    console.log(chalk.green.bold(`  🎸  ${copy.readyVibe}`));
    console.log('');
    return 'done';
  }
}

function webUi(stackId: string, frontend: string): boolean {
  return (
    stackId !== 'react-native' &&
    stackId !== 'macos' &&
    stackId !== 'ios' &&
    stackId !== 'android' &&
    frontend !== 'none' &&
    frontend !== 'native' &&
    frontend !== 'ratatui' &&
    frontend !== ''
  );
}

function prelineLabel(
  copy: ReturnType<typeof messages>,
  stackId: string,
  frontend: string,
  prelineMoon: boolean | undefined
): string {
  if (!webUi(stackId, frontend)) return '—';
  return prelineMoon ? copy.prelineYes : copy.prelineNo;
}
