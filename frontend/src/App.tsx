function App() {
  return (
    <main className="welcome">
      <section className="welcome-card" aria-labelledby="page-title">
        <p className="eyebrow">Document intelligence</p>
        <h1 id="page-title">AI Knowledge Hub</h1>
        <p className="description">
          Your workspace for exploring knowledge from your documents.
        </p>
        <span className="status">
          <span className="status-dot" aria-hidden="true" />
          Project initialized
        </span>
      </section>
    </main>
  );
}

export default App;
