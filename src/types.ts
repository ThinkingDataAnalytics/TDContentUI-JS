export const TEMPLATE_IDS = [
  'modal_image',
  'modal_image_text',
  'bottom_sheet_image',
  'bottom_sheet_image_text',
  'html',
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type NavigationAction = { type: 'WEB_URL' | 'DEEP_LINK'; target: string; dismiss?: boolean };
export type Action =
  { type: 'NONE' } | { type: 'DISMISS' } | { type: 'SUPPRESS_TODAY' } | NavigationAction;
export interface UIButton {
  id: string;
  text: string;
  action: Action;
}
export interface UIImage {
  url: string;
  alt?: string;
  action?: Action;
}
export interface TextStyle {
  color: string;
  fontSize: number;
  align: 'left' | 'center' | 'right';
}
export interface ButtonStyle {
  textColor: string;
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  cornerRadius: number;
  fontSize: number;
  paddingVertical: number;
}
export interface UIStyles {
  container: {
    backgroundColor: string;
    cornerRadius: number;
    widthPercent: number;
    landscapeWidthPercent: number;
    maxWidth: number;
  };
  image: { aspectRatio: '1/1' | '2/1' | '3/4' | '3/2' | '16/9' | 'auto'; fit: 'cover' };
  bottomSheet: { desktopPosition: 'left' | 'right' };
  title: TextStyle;
  body: TextStyle;
  buttonGroup: { direction: 'vertical' | 'horizontal' };
  buttons: Record<string, ButtonStyle>;
  closeButton: { color: string; backgroundColor: string; backgroundOpacity: number };
  overlay: { color: string; opacity: number };
}
export type StyleOverrides = {
  [Key in keyof UIStyles]?: Key extends 'buttons'
    ? Record<string, Partial<ButtonStyle>>
    : Partial<UIStyles[Key]>;
};
export interface UIBehavior {
  showCloseButton: boolean;
  closeOnOverlayClick: boolean;
  autoCloseSeconds: number;
}
interface ConfigBase {
  styles?: StyleOverrides;
  behavior?: Partial<UIBehavior>;
}
export interface StructuredUIConfig extends ConfigBase {
  template: { id: Exclude<TemplateId, 'html'>; version: 1 };
  data: { image?: UIImage; title?: string; body?: string; buttons?: UIButton[] };
}
export interface HtmlUIConfig extends ConfigBase {
  template: { id: 'html'; version: 1 };
  data: {
    html: string;
    /** Optional business buttons rendered beneath the HTML. */
    buttons?: UIButton[];
  };
}
/** Unknown top-level fields are ignored at runtime. */
export type UIConfig = StructuredUIConfig | HtmlUIConfig;
export interface NormalizedConfig {
  template: { id: TemplateId; version: 1 };
  data: {
    image?: Required<UIImage>;
    title?: string;
    body?: string;
    html?: string;
    buttons: UIButton[];
  };
  styles: UIStyles;
  behavior: UIBehavior;
}
export type CloseReason =
  | 'programmatic'
  | 'close_button'
  | 'overlay'
  | 'escape'
  | 'auto_close'
  | 'action'
  | 'skipped'
  | 'queue_full'
  | 'destroyed';
export type DisplayState = 'queued' | 'preparing' | 'visible' | 'closed' | 'failed';
export type DisplayStrategy = 'single' | 'queue' | 'stack';
export interface UIShowOptions {
  strategy?: DisplayStrategy;
}
export type ReadyResult = { status: 'shown' | 'closed' } | { status: 'failed'; error: Error };
export interface DisplayHandle {
  readonly id: string;
  readonly state: DisplayState;
  /** Always resolves, including when dismissed before loading completes. */
  readonly ready: Promise<ReadyResult>;
  close(reason?: CloseReason): void;
}
export interface ActionEvent {
  source: 'button' | 'image';
  elementId: string;
  /** Business button number in the template editor. */
  buttonSlot?: 1 | 2;
  action: Action;
}
export interface UIActionHandlers {
  navigate?: (action: NavigationAction, handle: DisplayHandle) => void | Promise<void>;
  suppressToday?: (handle: DisplayHandle) => void | Promise<void>;
}
export interface UICallbacks {
  onShown?: (handle: DisplayHandle) => void;
  /** Notifies accepted user clicks. */
  onAction?: (event: ActionEvent, handle: DisplayHandle) => void;
  /** Overrides navigation and supplies persistence for SUPPRESS_TODAY. */
  actionHandlers?: UIActionHandlers;
  onClose?: (event: { reason: CloseReason }, handle: DisplayHandle) => void;
  onError?: (error: Error, handle?: DisplayHandle) => void;
}
export interface UIOptions {
  device?: 'auto' | 'desktop' | 'mobile';
  zIndex?: number;
  resourceTimeoutMs?: number;
  /** Nonce for SDK-generated style and bootstrap elements under a host CSP. */
  nonce?: string;
  labels?: { dialog?: string; close?: string };
}
export interface ContentUI {
  show(config: UIConfig, callbacks?: UICallbacks, options?: UIShowOptions): DisplayHandle;
  destroy(): void;
}
