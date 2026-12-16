import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";

interface RouteDestination {
  path: string;
  element: ReactNode;
}

function RouteState() {
  const location = useLocation();

  return (
    <div data-testid="route-state">
      {location.pathname}
      {location.state === null ? "" : ` ${JSON.stringify(location.state)}`}
    </div>
  );
}

export function renderPage(
  page: ReactElement,
  initialPath: string,
  destinations: RouteDestination[] = [],
) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <RouteState />
      <Routes>
        <Route path={initialPath} element={page} />
        {destinations.map((destination) => (
          <Route
            key={destination.path}
            path={destination.path}
            element={destination.element}
          />
        ))}
      </Routes>
    </MemoryRouter>,
  );
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}
