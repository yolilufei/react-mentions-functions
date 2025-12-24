## 目的
向 AI 编码代理提供能在本仓库中立即上手的具体、可执行信息：工程结构、常用命令、约定、常见陷阱和示例文件位置。

## 快速命令
- **开发 demo**: `yarn start` （会使用 `demo/webpack.config.js`，需要 `NODE_OPTIONS=--openssl-legacy-provider`）
- **构建库**: `yarn build` （使用 `preconstruct build`，输出到 `dist/`）
- **运行测试**: `yarn test` （使用 `jest`，测试文件以 `.spec.js` 结尾）
- **格式化**: `yarn format` （prettier，项目使用单引号、无分号、trailing-comma es5）
- **静态检查**: `yarn lint` （eslint，目标目录：`src`、`test`、`demo`）

## 项目大局（Big Picture）
- 这是一个可复用的 React mentions 输入组件库，主要逻辑在 `src/` 中的组件与 `src/utils/` 工具函数之间分工：渲染/高亮/建议 UI 在组件里（例如 `src/MentionsInput.js`、`src/Highlighter.js`、`src/Suggestion.js`），字符串/索引/标记处理在 `src/utils/` 下的纯函数里（例如 `src/utils/applyChangeToValue.js`、`src/utils/mapPlainTextIndex.js`）。
- 发布流程由 `preconstruct` 和 `changesets` 驱动（见 `package.json` 的 `build` 与 `release` 脚本），演示站点在 `demo/`。
- 目标浏览器包含 IE11（见 `package.json` 的 `browserslist`），因此构建与 demo 可能依赖 polyfill 或特殊 Node 选项（`openssl-legacy-provider`）以兼容旧环境。

## 关键文件与示例位置
- **组件入口**: [src/MentionsInput.js](src/MentionsInput.js)
- **核心工具（常被复用）**: [src/utils/applyChangeToValue.js](src/utils/applyChangeToValue.js), [src/utils/mapPlainTextIndex.js](src/utils/mapPlainTextIndex.js), [src/utils/makeMentionsMarkup.js](src/utils/makeMentionsMarkup.js)
- **高亮 / 建议 UI**: [src/Highlighter.js](src/Highlighter.js), [src/Suggestion.js](src/Suggestion.js), [src/SuggestionsOverlay.js](src/SuggestionsOverlay.js)
- **Demo 配置**: [demo/webpack.config.js](demo/webpack.config.js) 与示例入口 `demo/src/index.js`（用于本地交互式调试）
- **测试配置**: `jest.config.js` 与 `tests.webpack.js`（项目使用 Jest + Enzyme/Testing Library 混合）

## 项目约定与编码风格（针对 AI）
- 测试命名：单元测试文件以 `.spec.js` 结尾并放在与被测文件同目录的 `src` 或 `src/utils` 下。
- 工具函数应保持纯函数风格；在添加新工具函数前优先查找 `src/utils/` 是否已有实现。
- 格式化配置：项目使用 `prettier --no-semi --single-quote --trailing-comma es5`，提交前应保持一致。
- Lint 目标：`src`, `test`, `demo`。自动修复规则不假定，请仅在必要时运行 `yarn lint` 并遵循现有规则。

## 常见任务示例（具体步骤）
- 本地打开 demo（快速调试组件交互）:

  1. `yarn` （安装依赖）
  2. `yarn start`（在浏览器打开本地 demo，并在 `demo/src/examples/` 查看各示例）

- 运行单元测试：`yarn test`。测试目标包括 `src/* .spec.js` 与 `src/utils/*.spec.js`。

- 打包发布（库）: `yarn build` -> 产物放在 `dist/`，发布由 `changeset` 管理（见 `yarn change`、`yarn release`）。

## 集成点与外部依赖
- 构建/发布：`preconstruct`、`changesets`。
- Demo / 本地开发：`webpack` / `webpack-dev-server`，并使用 `cross-env` 设置 `NODE_ENV` 与 `NODE_OPTIONS`。
- 测试库：`jest`, `enzyme`, `@testing-library/react`（注意不同测试文件可能使用不同测试工具链）

## 常见坑与注意事项（Repo-specific gotchas）
- Dev server 使用：`start` 脚本显式设置 `NODE_OPTIONS=--openssl-legacy-provider`，若本地 Node 版本较新可能需要该选项才能正常运行 demo。
- 目标支持 IE11，若新增 JS 语法或 API，请保证有相应 polyfill（或确认构建链会加入 polyfills）。
- 在添加新的导出/入口时，注意 `preconstruct` 的约定：源码入口与打包输出需与 `package.json` 的 `main`/`module` 对齐。

## 当你需要改动或新增功能时
- 优先在 `src/utils/` 寻找或复用已有算法（如索引映射、标记生成），添加对应 `.spec.js` 测试。
- 修改 UI 行为时，同时检查 `demo/src/examples/` 下是否需要新增示例以便人工验收。
- 变更构建或 demo 配置前，先阅读 [demo/webpack.config.js](demo/webpack.config.js) 与 `package.json` 的相关脚本。

## 反馈
如果这些内容有遗漏或你希望补充更具体的示例（例如某个 util 的调用链），请告诉我需要补充的目标文件或典型任务，我会迭代更新本文件。
