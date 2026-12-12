import { Scene } from "./Scene";
import { steps, position } from "./orbitSteps";

export function Orbit() {
  return <div className="orbit" data-testid="orbit">
    <Scene>
      <div className="hero-still">
        {steps.map(([title, description], i) => {
          const [x, y] = position(i);
          return <span className="waypoint" key={title} title={description}
            style={{left: (50 + x / 6.4) + "%", top: (50 - y / 3.6) + "%"}}>{title}</span>;
        })}
      </div>
    </Scene>
  </div>;
}
