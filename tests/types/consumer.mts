import { contentUI, getSDKVersion, type UICallbacks, type UIConfig } from 'td-content-ui-js';

const version: string = getSDKVersion();
void version;

const config: UIConfig = {
  template: { id: 'modal_image_text', version: 1 },
  data: { title: 'ESM' },
};
const callbacks: UICallbacks = {
  onAction(event) {
    const buttonSlot: 1 | 2 | undefined = event.buttonSlot;
    void buttonSlot;
  },
};
contentUI.show(config, callbacks);
