import { useState } from "react";

/** 首页和 M1 的名单共用：已读到设备时关列不重读；失败后关列才按普通名单重读。
 * 这里只决定换列是否触发读取。翻页、刷新等仍按当时的选列发请求。 */
export function useCustomerDeviceRead() {
  const [last, setLast] = useState({ key: 0, devices: false, ready: false, adding: false });
  function keyFor(devices: boolean) {
    if (devices === last.devices || (!devices && last.ready)) return last.key;
    return last.key + 1;
  }
  function start(devices: boolean) {
    if (!devices && !last.devices) return;
    setLast({ key: keyFor(devices), devices, ready: false, adding: devices && (!last.devices || last.adding) });
  }
  function complete() {
    setLast(read => read.devices ? { ...read, ready: true, adding: false } : read);
  }
  return { requested: last.devices, adding: last.adding, keyFor, start, complete };
}
