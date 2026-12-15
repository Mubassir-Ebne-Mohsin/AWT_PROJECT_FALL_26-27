/** Normal stop policy for deliberate leak controls. Fatal paths and watchdog expiry still exit. */
export function retainsWorkAfterStopV15({mode, role, code}) {
  return code === 0 && role === 'root'
    && ['leak-after-done', 'orphan-after-intermediate-exit'].includes(mode);
}
