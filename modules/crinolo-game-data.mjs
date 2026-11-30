const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function validateCrinoloGameData(gameData) {
  if (!isRecord(gameData)) throw new Error("Le JSON racine n’est pas un objet.");
  for (const key of ["unitData", "gearData", "relicData"]) {
    if (!isRecord(gameData[key]) || Object.keys(gameData[key]).length === 0) {
      throw new Error(`La section ${key} est absente, invalide ou vide.`);
    }
  }
  return gameData;
}

export async function loadCrinoloGameData(url, {
  fetchImpl = globalThis.fetch,
  setGameData,
} = {}) {
  try {
    if (typeof fetchImpl !== "function") throw new Error("La fonction fetch est indisponible.");
    const response = await fetchImpl(url, { cache: "force-cache" });
    if (!response?.ok) {
      throw new Error(`fichier gameData.json inaccessible (HTTP ${response?.status ?? "inconnu"}).`);
    }

    let gameData;
    try {
      gameData = await response.json();
    } catch {
      throw new Error("Le fichier gameData.json ne contient pas un JSON valide.");
    }

    validateCrinoloGameData(gameData);
    if (typeof setGameData !== "function") {
      throw new Error("Le calculateur Crinolo ne peut pas recevoir les données.");
    }
    setGameData(gameData);
    return gameData;
  } catch (error) {
    throw new Error(
      `Données de jeu Crinolo indisponibles : ${error?.message || String(error)} ` +
      "Reconstruisez statCalcData/gameData.json avec la commande documentée dans README.md."
    );
  }
}
