import { Html5Qrcode } from 'html5-qrcode'

export async function stopSafeQrScanner(qr: Html5Qrcode | null | undefined): Promise<void> {
  if (!qr) return
  try {
    if (qr.isScanning) {
      await qr.stop()
    }
  } catch {
    // ignore synchronous or async stop errors
  }
  try {
    qr.clear()
  } catch {
    // ignore clear errors
  }
}

export async function startSafeQrScanner(
  elemId: string,
  onDecode: (decoded: string) => void,
  opts?: { isCancelled?: () => boolean },
): Promise<{ qr: Html5Qrcode; stop: () => Promise<void> }> {
  const cancelled = () => Boolean(opts?.isCancelled?.())
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Este navegador o equipo no dispone de acceso a cámara. Usa "Subir foto de gafete QR".')
  }

  let cameraConfig: string | MediaTrackConstraints = { facingMode: 'environment' }
  try {
    const cams = await Html5Qrcode.getCameras()
    if (cancelled()) throw new Error('CANCELLED')
    if (cams && cams.length > 0) {
      const rear = cams.find((c) => /back|rear|environment|trasera/i.test(c.label))
      cameraConfig = rear ? rear.id : cams[0].id
    }
  } catch (e) {
    if (String((e as any)?.message || '') === 'CANCELLED') throw e
  }

  if (cancelled()) throw new Error('CANCELLED')
  const qr = new Html5Qrcode(elemId)
  const cfg = { fps: 10, qrbox: { width: 220, height: 220 } }
  try {
    await qr.start(cameraConfig, cfg, onDecode, () => undefined)
  } catch (e) {
    if (cancelled()) {
      await stopSafeQrScanner(qr)
      throw new Error('CANCELLED')
    }
    await qr.start({ facingMode: 'user' }, cfg, onDecode, () => undefined)
  }

  if (cancelled()) {
    await stopSafeQrScanner(qr)
    throw new Error('CANCELLED')
  }

  return {
    qr,
    stop: () => stopSafeQrScanner(qr),
  }
}

export function formatCameraErrorMessage(err: unknown): string {
  const msg = String((err as any)?.message || err || '').toLowerCase()
  if (msg.includes('permission') || msg.includes('notallowed') || msg.includes('denied')) {
    return 'Permiso de cámara denegado. Habilita el permiso en el navegador o usa "Subir foto de gafete QR".'
  }
  if (msg.includes('notfound') || msg.includes('no camera') || msg.includes('device')) {
    return 'No se detectó cámara disponible en este equipo. Usa "Subir foto de gafete QR" o lector USB.'
  }
  return 'No se pudo iniciar la cámara en este equipo. Usa "Subir foto de gafete QR" o lector USB.'
}
