const groups = ['starters', 'mains', 'desserts', 'unmapped', 'takeaway'];
const isId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= 128 && value.trim() === value;

// Reject unrelated data before forwarding. The server resolves the organisation,
// verifies the paired device and checks the command against current till state.
export function validDispatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const { action, requestId, billId, displayRef, target, occurredAt, billItemIds, undoOf } = value;
  const keys = ['action', 'requestId', 'billId', 'displayRef', 'target', 'occurredAt'];
  if (
    ![requestId, billId, displayRef].every(isId) ||
    typeof occurredAt !== 'string' ||
    occurredAt.length > 40 ||
    !Number.isFinite(Date.parse(occurredAt)) ||
    !(target === 'all' || groups.includes(target))
  ) {
    return false;
  }
  if (action === 'send') {
    if (
      target === 'unmapped' ||
      !Array.isArray(billItemIds) ||
      !billItemIds.length ||
      billItemIds.length > 1000 ||
      !billItemIds.every(isId) ||
      new Set(billItemIds).size !== billItemIds.length
    ) {
      return false;
    }
    keys.push('billItemIds');
  } else if (action === 'undo') {
    if (!isId(undoOf)) {
      return false;
    }
    keys.push('undoOf');
  } else if (action !== 'repeat' || target === 'all') {
    return false;
  }
  return Object.keys(value).every((key) => keys.includes(key));
}
