// The app talks to a local collection owner before the owner ever talks
// to the relay. A lost reply on this first hop is ambiguous. It can mean
// the command never arrived, or that it committed just before the
// connection broke. A blind retry could schedule a card twice or
// overwrite a newer name another device just gave the same deck.
//
//   tap with ticket T -> submit(T) -> saved -> reply lost
//          |                                      |
//          +---------- read receipt(T) <-----------+
//                         |        |
//                   committed     unknown -> keep the original error
//
// The host must look up the same collection, ticket and inputs. Its
// receipt type may be a study log entry or a list of native undo steps.
// Even an empty list is a successful answer after a process restart.
// No request to the relay belongs here, including on the failure path.
export async function submitCommand<T>(
  ticket: string,
  submit: (ticket: string) => Promise<T>,
  recover: (ticket: string) => Promise<T | null>,
): Promise<T> {
  try {
    return await submit(ticket);
  } catch (error) {
    // An unavailable owner cannot prove success. Preserve the first
    // exception (for instance, a stale card or a full disk).
    let saved: T | null;
    try {
      saved = await recover(ticket);
    } catch {
      throw error;
    }
    if (saved == null) throw error;
    return saved;
  }
}
