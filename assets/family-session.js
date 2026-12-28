(function () {
  const keys = {
    accessToken: "family-access-token",
    refreshToken: "family-refresh-token",
    profileSlug: "family-profile-slug",
    childName: "family-child-name"
  };
  const sessionKeys = Object.values(keys);
  const requiredKeys = [keys.accessToken, keys.refreshToken, keys.profileSlug];
  const persistentStorage = window.localStorage;
  const legacyStorage = window.sessionStorage;

  function hasSession(storage) {
    return requiredKeys.every((key) => Boolean(storage.getItem(key)));
  }

  if (!hasSession(persistentStorage) && hasSession(legacyStorage)) {
    sessionKeys.forEach((key) => {
      const value = legacyStorage.getItem(key);
      if (value !== null) persistentStorage.setItem(key, value);
    });
  }
  sessionKeys.forEach((key) => legacyStorage.removeItem(key));

  window.FamilyAccountSession = {
    getAccessToken: () => persistentStorage.getItem(keys.accessToken),
    getRefreshToken: () => persistentStorage.getItem(keys.refreshToken),
    getProfileSlug: () => persistentStorage.getItem(keys.profileSlug),
    save: ({ accessToken, refreshToken, profileSlug, childName }) => {
      persistentStorage.setItem(keys.accessToken, accessToken);
      persistentStorage.setItem(keys.refreshToken, refreshToken);
      persistentStorage.setItem(keys.profileSlug, profileSlug);
      persistentStorage.setItem(keys.childName, childName);
    },
    updateTokens: (accessToken, refreshToken) => {
      persistentStorage.setItem(keys.accessToken, accessToken);
      persistentStorage.setItem(keys.refreshToken, refreshToken);
    },
    hasSession: () => hasSession(persistentStorage),
    clear: () => {
      sessionKeys.forEach((key) => {
        persistentStorage.removeItem(key);
        legacyStorage.removeItem(key);
      });
    }
  };
})();
