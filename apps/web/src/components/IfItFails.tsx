import { Component, type ReactNode } from "react";

/** If the 3D scene breaks after all, the page hears about it and carries on instead of going blank. */
export class IfItFails extends Component<{ tell: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.tell();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
