export const getStoredProfile = () => {
  try {
    const profile = JSON.parse(localStorage.getItem("profile") || "null");
    if (profile) return profile;
    const user = JSON.parse(localStorage.getItem("user") || "null");
    return user?.profile || null;
  } catch {
    return null;
  }
};
