import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { authFetch } from "../utils/authFetch";
import { translations } from "../i18n/translations";
import { MatchScoreCard } from "../components/MatchScoreCard";
import { SeasonSummary, SideStats, getLevelText as levelText } from "../components/SeasonSummary";
import { CoachCard } from "../components/CoachCard";
import { SeasonRegistrationCard } from "../components/SeasonRegistrationCard";
import { InstallAppRow } from "../components/InstallApp";
import { PushToggleRow } from "../components/PushToggle";
import { EmptyState, Skeleton } from "../components/UiStates";

const RECENT_MATCHES = 5;
export const Profile = () => {
  const backendUrl = import.meta.env.VITE_BACKEND_URL;
  const navigate = useNavigate();
  const [language, setLanguage] = useState(localStorage.getItem("language") || "es");
  const t = translations[language] || translations.es;
  const [profileData, setProfileData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [myMatches, setMyMatches] = useState([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [myRank, setMyRank] = useState(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    name: "",
    last_name: "",
    nickname: "",
    phone: "",
    instagram: "",
    level: "",
  });

  const levelOptions = [
    { value: "Iniciación", label: t.register.levelInitiation },
    { value: "Bronce", label: t.register.levelBronze },
    { value: "Plata", label: t.register.levelSilver },
    { value: "Oro", label: t.register.levelGold },
    { value: "Diamante", label: t.register.levelDiamond },
    { value: "No lo sé / quiero que me valoréis", label: t.register.levelUnknown },
  ];
  const fillForm = (userData, playerProfile) => {
    setForm({
      name: userData?.name || "",
      last_name: userData?.last_name || "",
      nickname: userData?.nickname || "",
      phone: userData?.phone || "",
      instagram: userData?.instagram || "",
      level: playerProfile?.level || "",
    });
  };

  const storeProfile = (userData, playerProfile) => {
    setProfileData({ user: userData, profile: playerProfile });
    localStorage.setItem("user", JSON.stringify(userData));
    if (playerProfile) {
      localStorage.setItem("profile", JSON.stringify(playerProfile));
    }
  };

  const loadProfile = async () => {
    try {
      setLoading(true);
      setError("");
      setMessage("");
      const data = await authFetch(`${backendUrl}/api/profile`);
      if (!data) {
        setProfileData(null);
        return;
      }

      const userData = data.user || data;
      const playerProfile = data.profile || data.user?.profile || null;
      storeProfile(userData, playerProfile);
      fillForm(userData, playerProfile);
      if (playerProfile?.status === "approved") {
        loadMyMatches(playerProfile);
      }
    } catch (error) {
      console.error(error);
      setError(error.message || t.profile.loadError);
    } finally {
      setLoading(false);
    }
  };

  const loadMyMatches = async (playerProfile) => {
    const profileId = playerProfile.id;
    try {
      setMatchesLoading(true);
      const [matchesData, rankingData] = await Promise.all([
        authFetch(`${backendUrl}/api/matches`),
        playerProfile.level
          ? authFetch(
              `${backendUrl}/api/ranking?level=${encodeURIComponent(playerProfile.level)}`,
            ).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (matchesData) {
        const isMine = (player) => player && Number(player.id) === Number(profileId);
        const mine = matchesData
          .filter((match) => {
            return match.team_a?.some(isMine) || match.team_b?.some(isMine);
          })
          .sort((a, b) => String(b.played_at || "").localeCompare(String(a.played_at || "")));
        setMyMatches(mine);
      }

      if (Array.isArray(rankingData)) {
        const ranked = rankingData.filter((player) => player.is_ranked);
        const index = ranked.findIndex((player) => Number(player.id) === Number(profileId));
        setMyRank(
          index >= 0
            ? { position: index + 1, total: ranked.length, level: playerProfile.level }
            : null,
        );
      }
    } catch (error) {
      console.error(error);
    } finally {
      setMatchesLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);
  useEffect(() => {
    const handleLanguageChanged = () => {
      setLanguage(localStorage.getItem("language") || "es");
    };

    window.addEventListener("languageChanged", handleLanguageChanged);
    return () => {
      window.removeEventListener("languageChanged", handleLanguageChanged);
    };
  }, []);
  const [savingEmailPref, setSavingEmailPref] = useState(false);
  const toggleEmailNotifications = async () => {
    const current = profileData?.user?.email_notifications !== false;
    try {
      setSavingEmailPref(true);
      setError("");
      const data = await authFetch(`${backendUrl}/api/profile`, {
        method: "PUT",
        body: JSON.stringify({ email_notifications: !current }),
      });

      if (data?.user) {
        storeProfile(data.user, data.user.profile || profileData?.profile);
      }
    } catch (error) {
      console.error(error);
      setError(error.message || t.profile.saveError);
    } finally {
      setSavingEmailPref(false);
    }
  };

  const changeLanguage = (value) => {
    localStorage.setItem("language", value);
    setLanguage(value);
    window.dispatchEvent(new Event("languageChanged"));
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("profile");
    navigate("/");
  };

  const handleProfileImageChange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    setMessage("");
    setError("");
    if (!file.type.startsWith("image/")) {
      setError(t.profile.imageFileError);
      return;
    }

    if (file.size > 1e6) {
      setError(t.profile.imageSizeError);
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        setPhotoLoading(true);
        setError("");
        setMessage("");
        const data = await authFetch(`${backendUrl}/api/profile/photo`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            profile_image: reader.result,
          }),
        });

        if (!data) return;
        const updatedUser = data.user;
        const updatedProfile = updatedUser.profile || profileData?.profile;
        setProfileData({
          user: updatedUser,
          profile: updatedProfile,
        });

        localStorage.setItem("user", JSON.stringify(updatedUser));
        if (updatedProfile) {
          localStorage.setItem("profile", JSON.stringify(updatedProfile));
        }

        setMessage(t.profile.photoSuccess);
      } catch (error) {
        console.error(error);
        setError(error.message || t.profile.photoError);
      } finally {
        setPhotoLoading(false);
        event.target.value = "";
      }
    };

    reader.readAsDataURL(file);
  };

  const handleFormChange = (event) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setFormError("");
    setMessage("");
    setError("");
    const levelLocked =
      profileData?.profile?.status === "approved" && !!profileData?.profile?.level;
    if (!form.level) {
      setFormError(t.profile.levelRequired);
      return;
    }

    const payload = {
      name: form.name,
      last_name: form.last_name,
      nickname: form.nickname,
      phone: form.phone,
      instagram: form.instagram,
    };

    if (!levelLocked) {
      payload.level = form.level;
    }

    try {
      setSaving(true);
      const data = await authFetch(`${backendUrl}/api/profile`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });

      if (!data) return;
      const updatedUser = data.user;
      const updatedProfile = updatedUser.profile || profileData?.profile;
      storeProfile(updatedUser, updatedProfile);
      fillForm(updatedUser, updatedProfile);
      setEditing(false);
      setMessage(t.profile.saveSuccess);
      window.scrollTo(0, 0);
    } catch (error) {
      console.error(error);
      setFormError(error.message || t.profile.saveError);
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    fillForm(profileData?.user, profileData?.profile);
    setFormError("");
    setEditing(false);
  };

  const getProfileStatusText = (status) => {
    if (status === "approved") return t.profile.approved;
    if (status === "pending") return t.profile.pending;
    if (status === "rejected") return t.profile.rejected;
    return t.profile.unknownStatus;
  };

  const getProfileStatusClass = (status) => {
    if (status === "approved") return "approved";
    if (status === "rejected") return "rejected";
    return "pending";
  };

  if (loading) {
    return (
      <section className="profile-page">
        <div className="profile-loading-card">
          <h1>{t.profile.title}</h1>
          <p>{t.profile.loading}</p>
        </div>
      </section>
    );
  }

  if (error && !profileData) {
    return (
      <section className="profile-page">
        <div className="profile-error-card">
          <h1>{t.profile.title}</h1>
          <div className="error-message">{error}</div>
          <button type="button" className="primary-button" onClick={loadProfile}>
            {t.profile.retry}
          </button>
        </div>
      </section>
    );
  }

  if (!profileData) {
    return (
      <section className="profile-page">
        <div className="profile-error-card">
          <h1>{t.profile.title}</h1>
          <div className="error-message">{t.profile.notFound}</div>
          <button type="button" className="primary-button" onClick={handleLogout}>
            {t.profile.loginAgain}
          </button>
        </div>
      </section>
    );
  }

  const { user, profile } = profileData;
  const profileStatus = profile?.status || "pending";
  const isApproved = profileStatus === "approved";
  const isAdminOnly = user?.is_admin === true && !profile;
  const isIncomplete = !isAdminOnly && (!profile?.level || !user?.last_name);
  const showForm = !isAdminOnly && (isIncomplete || editing);
  const levelLocked = isApproved && !!profile?.level;
  const getLevelText = (value) => levelText(t, value);
  const profileForm = (
    <form
      className={`profile-info-card profile-edit-card ${isIncomplete ? "highlight" : ""}`}
      onSubmit={handleSaveProfile}
    >
      <span>{isIncomplete ? t.profile.completeKicker : t.profile.editProfile}</span>
      <h2>{isIncomplete ? t.profile.completeTitle : t.profile.editTitle}</h2>
      <p>{isIncomplete ? t.profile.completeText : t.profile.editText}</p>
      {formError && <div className="error-message">{formError}</div>}
      <div className="profile-edit-grid">
        <div className="form-group profile-edit-full">
          <label>{t.profile.email}</label>
          <input type="email" value={user?.email || ""} readOnly disabled />
          <small>{t.profile.emailReadOnly}</small>
        </div>
        <div className="form-group">
          <label>{t.profile.name}</label>
          <input
            type="text"
            name="name"
            value={form.name}
            onChange={handleFormChange}
            autoComplete="given-name"
            required
          />
        </div>
        <div className="form-group">
          <label>{t.profile.lastName}</label>
          <input
            type="text"
            name="last_name"
            value={form.last_name}
            onChange={handleFormChange}
            placeholder={t.profile.lastNamePlaceholder}
            autoComplete="family-name"
          />
        </div>
        <div className="form-group">
          <label>{t.profile.nickname}</label>
          <input
            type="text"
            name="nickname"
            value={form.nickname}
            onChange={handleFormChange}
            maxLength={30}
            required
          />
          <small>{t.profile.nicknameHelp}</small>
        </div>
        <div className="form-group">
          <label>{t.profile.phone}</label>
          <input
            type="tel"
            name="phone"
            value={form.phone}
            onChange={handleFormChange}
            autoComplete="tel"
            required
          />
        </div>
        <div className="form-group">
          <label>{t.profile.level}</label>
          <select
            name="level"
            value={form.level}
            onChange={handleFormChange}
            disabled={levelLocked}
            required
          >
            <option value="">{t.profile.selectLevel}</option>
            {levelOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {levelLocked && <small>{t.profile.levelLocked}</small>}
        </div>
        <div className="form-group">
          <label>{t.profile.instagram}</label>
          <input
            type="text"
            name="instagram"
            value={form.instagram}
            onChange={handleFormChange}
            placeholder={t.profile.instagramPlaceholder}
          />
        </div>
      </div>
      <div className="profile-edit-actions">
        <button type="submit" className="primary-button" disabled={saving}>
          {saving ? t.profile.saving : t.profile.save}
        </button>
        {!isIncomplete && (
          <button
            type="button"
            className="secondary-button"
            onClick={handleCancelEdit}
            disabled={saving}
          >
            {t.profile.cancel}
          </button>
        )}
      </div>
    </form>
  );
  return (
    <section className="profile-page">
      {message && <div className="success-message">{message}</div>}
      {error && <div className="error-message">{error}</div>}
      <div className="profile-hero pf-hero-compact">
        {/* La foto se cambia pulsándola */}
        <label
          className={`pf-avatar-btn ${photoLoading ? "is-loading" : ""}`}
          title={t.profile.changePhoto}
        >
          <span className="profile-avatar-large">
            {user?.profile_image ? (
              <img src={user.profile_image} alt={user?.nickname || t.profile.profilePhotoAlt} />
            ) : (
              user?.nickname?.charAt(0)?.toUpperCase() || "J"
            )}
          </span>
          <span className="pf-avatar-cam" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14">
              <path
                d="M4 8h3l2-3h6l2 3h3v11H4z"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          </span>
          <span className="sr-only">{photoLoading ? t.profile.uploading : t.profile.changePhoto}</span>
          <input
            type="file"
            accept="image/*"
            onChange={handleProfileImageChange}
            disabled={photoLoading}
          />
        </label>
        <div className="pf-hero-info">
          <h1>{user?.nickname || t.profile.defaultPlayer}</h1>
          <p>
            {user?.name || "-"} {user?.last_name || ""}
            {profile?.level && !isAdminOnly && <span className="pf-hero-level"> · {levelText(t, profile.level)}</span>}
          </p>
          {/* "Perfil aprobado" es lo normal: solo se avisa si falta algo. */}
          {(isAdminOnly || profileStatus !== "approved") && (
            <div
              className={`profile-status-pill ${isAdminOnly ? "approved" : getProfileStatusClass(profileStatus)}`}
            >
              {isAdminOnly ? t.profile.adminRole : getProfileStatusText(profileStatus)}
            </div>
          )}
        </div>
        {!isIncomplete && !isAdminOnly && (
          <button
            type="button"
            className={`profile-edit-btn pf-hero-edit ${editing ? "active" : ""}`}
            onClick={() => (editing ? handleCancelEdit() : setEditing(true))}
            aria-expanded={editing}
          >
            {editing ? t.profile.cancel : t.profile.editProfile}
          </button>
        )}
      </div>
      <div className="profile-body">
        {showForm && profileForm}
        {isApproved && !isAdminOnly && (
          <SeasonRegistrationCard
            t={t}
            language={language}
            onChange={(registrationData) => {
              if (registrationData?.is_registered && profile) loadMyMatches(profile);
            }}
          />
        )}
        {isApproved ? (
          <section className="profile-matches" aria-labelledby="profile-matches-title">
            <div className="profile-matches-head">
              <div>
                <h2 id="profile-matches-title">{t.profile.yourMatches}</h2>
                {myMatches[0]?.season && (
                  <p className="profile-matches-season">{myMatches[0].season}</p>
                )}
              </div>
              {myMatches.length > 0 && (
                <Link to="/matches" className="profile-see-all">
                  {t.profile.seeAll}
                  {" →"}
                </Link>
              )}
            </div>
            <SeasonSummary
              stats={profile}
              rank={myRank}
              matches={myMatches}
              profileId={profile?.id}
              t={t}
            />
            <SideStats matches={myMatches} profileId={profile?.id} t={t} />
            {!matchesLoading && myMatches.length > 0 && (
              <CoachCard t={t.coach} matchesCount={myMatches.length} />
            )}
            {matchesLoading && <Skeleton variant="cards" count={2} label={t.profile.loadingMatches} />}
            {!matchesLoading && myMatches.length === 0 && (
              <EmptyState icon="ball" title={t.profile.noMatchesTitle} text={t.profile.noMatchesText}>
                <Link to="/open-matches" className="pd-btn primary">
                  {t.profile.play}
                </Link>
              </EmptyState>
            )}
            {!matchesLoading && myMatches.length > 0 && (
              <div className="mt-list pf-list">
                {myMatches.slice(0, RECENT_MATCHES).map((match) => (
                  <MatchScoreCard
                    key={match.id}
                    match={match}
                    myProfileId={profile?.id}
                    t={t}
                    language={language}
                    levelLabel={getLevelText(match.level)}
                    variant="feature"
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          !isIncomplete &&
          !isAdminOnly && (
            <div className="profile-info-card">
              <span>{t.profile.activity}</span>
              <h2>{t.profile.pendingTitle}</h2>
              <p>{t.profile.pendingText}</p>
              <button type="button" className="secondary-button profile-info-action" disabled>
                {t.profile.waitingApproval}
              </button>
            </div>
          )
        )}
        <section className="pf-account" aria-labelledby="pf-account-title">
          <h2 id="pf-account-title">{t.profile.accountTitle}</h2>
          <div className="pf-account-list">
            {isAdminOnly && (
              <Link to="/admin" className="pf-account-row">
                <span>{t.profile.adminPanel}</span>
                <span className="pf-chevron" aria-hidden="true">
                  ›
                </span>
              </Link>
            )}
            <Link to="/rules" className="pf-account-row">
              <span>{t.profile.rules}</span>
              <span className="pf-chevron" aria-hidden="true">
                ›
              </span>
            </Link>
            <InstallAppRow />
            <PushToggleRow t={t.profile} />
            <div className="pf-account-row pf-account-switch-row">
              <span className="pf-account-label">
                <span id="pf-email-label">{t.profile.emailNotifications}</span>
                <small>{t.profile.emailNotificationsHelp}</small>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={user?.email_notifications !== false}
                aria-labelledby="pf-email-label"
                className={`pf-switch ${user?.email_notifications !== false ? "on" : ""}`}
                onClick={toggleEmailNotifications}
                disabled={savingEmailPref}
              >
                <span />
              </button>
            </div>
            <div className="pf-account-row">
              <span id="pf-language-label">{t.profile.language}</span>
              <div className="pf-segmented" role="group" aria-labelledby="pf-language-label">
                {[
                  { value: "es", label: "ES" },
                  { value: "en", label: "EN" },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={language === option.value ? "active" : ""}
                    aria-pressed={language === option.value}
                    onClick={() => changeLanguage(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className="pf-account-row logout" onClick={handleLogout}>
              <span>{t.profile.logout}</span>
            </button>
          </div>
        </section>
      </div>
    </section>
  );
};
