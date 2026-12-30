import QRCode from 'qrcode';

const QUIET_ZONE = 4; // empty modules around the code, as the QR standard asks
const MIN_SCALE = 4; // pixels per module; phones struggle to read less

/**
 * A QR code as a PNG data URL. Modules are a whole number of pixels wide so that they stay sharp,
 * and the code grows past the size asked for when its modules would get too small to scan.
 * @returns {Promise<{url: String, size: Number, raised: Boolean}>} Rejects when the text does not fit
 */
export const makeQrCode = async (text, wantedSize) => {
  const code = QRCode.create(text);
  const modules = code.modules.size + 2 * QUIET_ZONE;
  const fitting = Math.floor(wantedSize / modules);
  const scale = Math.max(MIN_SCALE, fitting);
  return {
    url: await QRCode.toDataURL(code.segments, { version: code.version, scale, margin: QUIET_ZONE }),
    size: modules * scale,
    raised: fitting < MIN_SCALE,
  };
};
