// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+): the guest
// Wi-Fi on and off (refused unless "Allow the Wi-Fi control" is ticked) and
// the reboot of the box (refused unless "Allow the reboot" is ticked). A
// failure throws an ActionFailure (red in Gladys).
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async guest_wifi_on(hub) {
    await hub.setWifi('guest', true);
    return undefined;
  },
  async guest_wifi_off(hub) {
    await hub.setWifi('guest', false);
    return undefined;
  },
  async reboot_box(hub) {
    await hub.reboot();
    return undefined;
  },
};
