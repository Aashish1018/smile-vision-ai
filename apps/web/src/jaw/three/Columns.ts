import { CylinderGeometry, Group, MathUtils, Mesh, MeshPhysicalMaterial, SphereGeometry } from "three";
import { CHART_Z, columnX, type ToothChart } from "./chart";

/** The gum-pink columns that teeth land on when the jaw turns into a bar chart. Add `group` to the upper arch. */
export class Columns {
  readonly group = new Group();
  private readonly gum = new MeshPhysicalMaterial({
    color: "#f0777a", roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.94,
  });
  private readonly shaft: CylinderGeometry;
  private readonly cuff: SphereGeometry;
  private readonly columns: { body: Mesh; top: Mesh }[];

  /** Keeps `chart` and reads it again on every update, so its sizes and its teeth, up to `most`, may change. */
  constructor(private readonly chart: ToothChart, most = chart.teeth.length) {
    const { radius } = chart;
    this.shaft = new CylinderGeometry(radius, radius + 0.2, 1, 28).translate(0, 0.5, 0);
    this.cuff = new SphereGeometry(radius * 1.145, 28, 18).scale(1, 0.62, 1);
    this.columns = Array.from({ length: most }, () => {
      const body = new Mesh(this.shaft, this.gum);
      const top = new Mesh(this.cuff, this.gum);
      this.group.add(body, top);
      return { body, top };
    });
  }

  /** `amount` is how far the jaw has become a chart; `heights` are 0..1. */
  update(amount: number, heights: number[]) {
    this.group.visible = amount > 0.02;
    if (!this.group.visible) return;
    const { floor, tall, teeth } = this.chart;
    const foot = floor - 8;
    this.columns.forEach(({ body, top }, i) => {
      // Down well before the fade ends, or the last few would linger over whatever comes next.
      const rise = MathUtils.smoothstep(amount, 0.24 + 0.02 * i, 0.62 + 0.03 * i);
      const height = Math.max(0.01, (floor + (heights[i] ?? 0) * tall - foot + 0.6) * rise);
      body.scale.y = height;
      body.position.set(columnX(this.chart, i), foot, CHART_Z);
      top.position.set(columnX(this.chart, i), foot + height - 0.4, CHART_Z);
      top.scale.setScalar(Math.min(1, rise * 6));
      top.visible = body.visible = rise > 0.01 && i < teeth.length;
    });
  }

  dispose() {
    this.group.removeFromParent();
    this.shaft.dispose();
    this.cuff.dispose();
    this.gum.dispose();
  }
}
