import sdk = require('td-content-ui-js');

const version: string = sdk.getSDKVersion();
void version;

const config: sdk.UIConfig = {
  template: { id: 'html', version: 1 },
  data: { html: '<p>CommonJS</p>' },
};
const handle: sdk.DisplayHandle = sdk.contentUI.show(config);
void handle.ready;
