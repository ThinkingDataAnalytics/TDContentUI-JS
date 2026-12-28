declare const __TD_CONTENT_UI_VERSION__: string;

export function getSDKVersion(): string {
  return __TD_CONTENT_UI_VERSION__;
}

export { contentUI, createContentUI } from './runtime.js';
export { createDefaultStyles, UIError } from './protocol.js';
export { TEMPLATE_IDS } from './types.js';
export type {
  Action,
  ActionEvent,
  ButtonStyle,
  CloseReason,
  ContentUI,
  DisplayHandle,
  DisplayState,
  DisplayStrategy,
  HtmlUIConfig,
  NavigationAction,
  ReadyResult,
  StructuredUIConfig,
  StyleOverrides,
  TemplateId,
  TextStyle,
  UIButton,
  UIActionHandlers,
  UIBehavior,
  UICallbacks,
  UIConfig,
  UIImage,
  UIOptions,
  UIShowOptions,
  UIStyles,
} from './types.js';
