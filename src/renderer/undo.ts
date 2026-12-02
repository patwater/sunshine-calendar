export interface UndoAction {
  label: string;
  undo(): Promise<void>;
  redo(): Promise<void>;
}

/** Multi-step undo/redo of calendar and Event Bank actions. New actions discard the redo branch. */
export class UndoStack {
  private done: UndoAction[] = [];
  private undone: UndoAction[] = [];
  private busy = false;
  constructor(private readonly changed: () => void) {}

  push(action: UndoAction) {
    this.done.push(action);
    if (this.done.length > 100) this.done.shift();
    this.undone = [];
    this.changed();
  }
  get undoLabel() {
    return this.done.at(-1)?.label;
  }
  get redoLabel() {
    return this.undone.at(-1)?.label;
  }
  async undo() {
    const action = this.done.at(-1);
    if (!action || this.busy) return;
    this.busy = true;
    try {
      await action.undo();
      this.done.pop();
      this.undone.push(action);
    } finally {
      this.busy = false;
      this.changed();
    }
  }
  async redo() {
    const action = this.undone.at(-1);
    if (!action || this.busy) return;
    this.busy = true;
    try {
      await action.redo();
      this.undone.pop();
      this.done.push(action);
    } finally {
      this.busy = false;
      this.changed();
    }
  }
}
