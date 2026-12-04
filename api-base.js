(function () {
    const hostname = window.location.hostname;
    const isLocalFile = window.location.protocol === "file:";
    const usesCurrentOrigin = window.location.protocol === "https:" ||
        window.location.port === "5000";

    window.AGROFARMING_API_BASE = isLocalFile
        ? "http://localhost:5000"
        : usesCurrentOrigin
            ? window.location.origin
            : `http://${hostname || "localhost"}:5000`;
})();
