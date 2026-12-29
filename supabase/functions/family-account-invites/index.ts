import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type FamilyProfile = {
  slug: string;
  full_name: string;
  role: string;
  account_status: string;
  auth_user_id: string | null;
  family_root_slug: string | null;
};

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function createTemporaryPassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%_-";
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

async function getFamilyProfile(admin: SupabaseClient, userId: string): Promise<FamilyProfile> {
  const { data, error } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
    .eq("auth_user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not verify the family profile.");
  if (!data || data.account_status !== "active") {
    throw new RequestError("An active family profile is required.", 403);
  }
  return data;
}

async function hasFamilyRelation(admin: SupabaseClient, firstSlug: string, secondSlug: string) {
  for (const [profileSlug, relatedSlug] of [
    [firstSlug, secondSlug],
    [secondSlug, firstSlug]
  ]) {
    const { data, error } = await admin
      .from("family_profile_relations")
      .select("id")
      .eq("profile_slug", profileSlug)
      .eq("related_slug", relatedSlug)
      .limit(1);
    if (error) throw new Error("Could not verify the family relationship.");
    if (data?.length) return true;
  }
  return false;
}

async function shareFamilyBranch(admin: SupabaseClient, firstSlug: string, secondSlug: string) {
  const { data: profiles, error } = await admin
    .from("family_profiles")
    .select("slug,family_root_slug")
    .in("slug", [firstSlug, secondSlug]);
  if (error) throw new Error("Could not verify the family branch.");
  if (!profiles || profiles.length !== 2) return false;
  const firstProfile = profiles.find((profile) => profile.slug === firstSlug);
  const secondProfile = profiles.find((profile) => profile.slug === secondSlug);
  return Boolean(
    firstProfile?.family_root_slug
    && firstProfile.family_root_slug === secondProfile?.family_root_slug
  );
}

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function profileSlugBase(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "family-member";
}

const familyRoots = new Map([
  ["atam-david", "Atam David"],
  ["enang-tiana-lasib", "Enang Tiana Lasib"],
  ["lamfana-tiana-tok", "Lamfana Tiana Tok"],
  ["gusting-tiana", "Gusting Tiana"],
  ["gumising-tiana", "Gumising Tiana"],
  ["fening-tiana-lawian", "Fening Tiana Lawian"],
  ["miguel-tiana", "Miguel Tiana"],
  ["lita-tiana-tubong", "Lita Tiana Tubong"]
]);
const familyRootAliases = new Map([
  ["miguel-tiana", ["Miguel Gusanan Tiana"]]
]);

async function ensureMemberProfile(
  admin: SupabaseClient,
  name: string,
  preferredSlug = ""
): Promise<{ profile: FamilyProfile; created: boolean }> {
  const { data: profiles, error: profilesError } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
    .eq("role", "member")
    .limit(1000);
  if (profilesError) throw new Error("Could not check the family member profile.");
  const matches = (profiles || []).filter((profile) => normalizeName(profile.full_name) === normalizeName(name));
  if (matches.length > 1) {
    throw new RequestError("More than one profile has this name. Ask the Super Admin to link the correct profile.", 409);
  }
  if (matches.length === 1) return { profile: matches[0] as FamilyProfile, created: false };

  const baseSlug = preferredSlug || profileSlugBase(name);
  for (let attempt = 1; attempt <= 1000; attempt += 1) {
    const suffix = attempt === 1 ? "" : `-${attempt}`;
    const candidateSlug = `${baseSlug.slice(0, 80 - suffix.length).replace(/-+$/g, "")}${suffix}`;
    const { data: createdProfile, error: createProfileError } = await admin
      .from("family_profiles")
      .insert({
        slug: candidateSlug,
        full_name: name,
        role: "member"
      })
      .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
      .maybeSingle();
    if (!createProfileError && createdProfile) {
      return { profile: createdProfile as FamilyProfile, created: true };
    }
    if (createProfileError?.code !== "23505") {
      throw new Error("Could not create the family member profile.");
    }

    const { data: slugCollision, error: collisionError } = await admin
      .from("family_profiles")
      .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
      .eq("slug", candidateSlug)
      .maybeSingle();
    if (collisionError) throw new Error("Could not check the family member profile URL.");
    if (slugCollision && normalizeName(slugCollision.full_name) === normalizeName(name)) {
      return { profile: slugCollision as FamilyProfile, created: false };
    }
    if (preferredSlug && attempt === 1) {
      throw new RequestError("The chosen family profile URL is already used by another person.", 409);
    }
  }
  throw new Error("Could not generate a unique profile URL for this family member.");
}

async function handleAddRelative(
  admin: SupabaseClient,
  creator: FamilyProfile,
  body: Record<string, unknown>
) {
  if (creator.role !== "super_admin" && creator.role !== "member") {
    throw new RequestError("Only a family member or Super Admin can add family relationships.", 403);
  }
  if (creator.role === "member") {
    const { data: creatorInvite, error: creatorInviteError } = await admin
      .from("family_account_invites")
      .select("status,must_change_password")
      .eq("recipient_auth_user_id", creator.auth_user_id || "")
      .maybeSingle();
    if (creatorInviteError) throw new Error("Could not verify family account access.");
    if (creatorInvite && (creatorInvite.status !== "approved" || creatorInvite.must_change_password)) {
      throw new RequestError("Your family account must be approved before you can add relatives.", 403);
    }
  }

  const ownerName = typeof body.owner_name === "string" ? body.owner_name.trim().replace(/\s+/g, " ") : "";
  const ownerSlug = typeof body.owner_slug === "string" ? body.owner_slug.trim() : "";
  const ownerRelationId = typeof body.owner_relation_id === "string" ? body.owner_relation_id : "";
  const ownerRelationProfileSlug = typeof body.owner_relation_profile_slug === "string"
    ? body.owner_relation_profile_slug.trim()
    : "";
  const relativeName = typeof body.relative_name === "string" ? body.relative_name.trim().replace(/\s+/g, " ") : "";
  const relationType = body.relation_type;
  if (!ownerName || ownerName.length > 200 || !relativeName || relativeName.length > 200) {
    throw new RequestError("Enter a family member name between 1 and 200 characters.", 400);
  }
  if (relationType !== "spouse" && relationType !== "child") {
    throw new RequestError("Choose spouse or child as the relationship type.", 400);
  }
  const validOwnerRelation = /^[1-9]\d{0,18}$/.test(ownerRelationId)
    && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(ownerRelationProfileSlug);
  if (creator.role === "member") {
    const memberOwnerSlug = ownerSlug || (validOwnerRelation ? ownerRelationProfileSlug : "");
    if (!memberOwnerSlug) {
      throw new RequestError("Choose your own profile or one of your child profiles.", 403);
    }
    if (memberOwnerSlug !== creator.slug) {
      if (relationType !== "child") {
        throw new RequestError("You can add children to your child profiles, but only your own spouse.", 403);
      }
      const { data: childLink, error: childLinkError } = await admin
        .from("family_profile_relations")
        .select("id")
        .eq("profile_slug", creator.slug)
        .eq("related_slug", memberOwnerSlug)
        .eq("relation_type", "child")
        .limit(1);
      if (childLinkError) throw new Error("Could not verify your family relationship.");
      if (!childLink?.length) {
        throw new RequestError("You can only add grandchildren under your own child profile.", 403);
      }
    }
  }

  let ownerProfile: FamilyProfile | null = null;
  let ownerCreatedSlug = "";
  if (ownerSlug && familyRoots.has(ownerSlug)) {
    const rootName = familyRoots.get(ownerSlug) || "";
    const acceptedRootNames = [rootName, ...(familyRootAliases.get(ownerSlug) || [])];
    if (!acceptedRootNames.some((name) => normalizeName(name) === normalizeName(ownerName))) {
      throw new RequestError("The selected family branch does not match its saved name.", 400);
    }
    const { data: rootSlugProfile, error: rootSlugError } = await admin
      .from("family_profiles")
      .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
      .eq("slug", ownerSlug)
      .maybeSingle();
    if (rootSlugError) throw new Error("Could not verify the selected family branch.");
    if (rootSlugProfile
      && rootSlugProfile.role === "member"
      && acceptedRootNames.some((name) => normalizeName(name) === normalizeName(rootSlugProfile.full_name))) {
      ownerProfile = rootSlugProfile as FamilyProfile;
    } else {
      const ensuredOwner = await ensureMemberProfile(admin, rootName, ownerSlug);
      ownerProfile = ensuredOwner.profile;
      if (ensuredOwner.created) ownerCreatedSlug = ownerProfile.slug;
    }
  } else if (ownerSlug) {
    const { data, error } = await admin
      .from("family_profiles")
      .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
      .eq("slug", ownerSlug)
      .maybeSingle();
    if (error) throw new Error("Could not verify the selected family member.");
    if (!data || data.role !== "member" || normalizeName(data.full_name) !== normalizeName(ownerName)) {
      throw new RequestError("The selected family member profile could not be verified.", 404);
    }
    ownerProfile = data as FamilyProfile;
  } else if (/^[1-9]\d{0,18}$/.test(ownerRelationId)
    && /^[a-z0-9][a-z0-9-]{0,79}$/i.test(ownerRelationProfileSlug)) {
    const { data: ownerRelation, error: relationError } = await admin
      .from("family_profile_relations")
      .select("id,profile_slug,related_slug,related_name")
      .eq("id", ownerRelationId)
      .eq("profile_slug", ownerRelationProfileSlug)
      .maybeSingle();
    if (relationError) throw new Error("Could not verify the selected family relationship.");
    if (!ownerRelation || normalizeName(ownerRelation.related_name) !== normalizeName(ownerName)) {
      throw new RequestError("The selected family relationship could not be verified.", 404);
    }
    if (ownerRelation.related_slug) {
      const { data, error } = await admin
        .from("family_profiles")
        .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
        .eq("slug", ownerRelation.related_slug)
        .maybeSingle();
      if (error) throw new Error("Could not load the selected family member.");
      if (!data || data.role !== "member") throw new RequestError("The selected family member profile is unavailable.", 404);
      ownerProfile = data as FamilyProfile;
    } else {
      const ensuredOwner = await ensureMemberProfile(admin, ownerRelation.related_name);
      ownerProfile = ensuredOwner.profile;
      const { data: linkedOwner, error: linkError } = await admin
        .from("family_profile_relations")
        .update({ related_slug: ownerProfile.slug })
        .eq("id", ownerRelation.id)
        .eq("profile_slug", ownerRelation.profile_slug)
        .is("related_slug", null)
        .select("id")
        .maybeSingle();
      if (linkError) throw new Error("Could not link the selected family member to their profile.");
      if (!linkedOwner) {
        const { data: currentRelation, error: reloadError } = await admin
          .from("family_profile_relations")
          .select("related_slug")
          .eq("id", ownerRelation.id)
          .eq("profile_slug", ownerRelation.profile_slug)
          .maybeSingle();
        if (reloadError) throw new Error("Could not verify the selected family member profile link.");
        if (currentRelation?.related_slug !== ownerProfile.slug) {
          throw new RequestError("The selected family relationship changed. Please try again.", 409);
        }
      }
    }
  } else {
    const ensuredOwner = await ensureMemberProfile(admin, ownerName);
    ownerProfile = ensuredOwner.profile;
    if (ensuredOwner.created) ownerCreatedSlug = ownerProfile.slug;
  }

  if (!ownerProfile || ownerProfile.account_status !== "active") {
    throw new RequestError("The selected family member profile is not active.", 409);
  }
  const allowedOwnerNames = ownerSlug && familyRoots.has(ownerSlug)
    ? [familyRoots.get(ownerSlug) || "", ...(familyRootAliases.get(ownerSlug) || [])]
    : [ownerName];
  if (!allowedOwnerNames.some((name) => normalizeName(name) === normalizeName(ownerProfile?.full_name || ""))) {
    throw new RequestError("The selected family member does not match the saved profile.", 409);
  }
  if (creator.role === "member") {
    if (!creator.family_root_slug || creator.family_root_slug !== ownerProfile.family_root_slug) {
      throw new RequestError("You can only add relatives within your own family branch.", 403);
    }
    if (ownerProfile.slug !== creator.slug) {
      if (relationType !== "child") {
        throw new RequestError("You can add children to your child profiles, but only your own spouse.", 403);
      }
      const { data: childLink, error: childLinkError } = await admin
        .from("family_profile_relations")
        .select("id")
        .eq("profile_slug", creator.slug)
        .eq("related_slug", ownerProfile.slug)
        .eq("relation_type", "child")
        .limit(1);
      if (childLinkError) throw new Error("Could not verify your family relationship.");
      if (!childLink?.length) {
        throw new RequestError("You can only add grandchildren under your own child profile.", 403);
      }
    }
  }

  let relativeWasCreated = false;
  let relativeCreatedSlug = "";
  try {
    const ensuredRelative = await ensureMemberProfile(admin, relativeName);
    const relativeProfile = ensuredRelative.profile;
    relativeWasCreated = ensuredRelative.created;
    if (relativeWasCreated) relativeCreatedSlug = relativeProfile.slug;
    if (relativeProfile.slug === ownerProfile.slug) {
      throw new RequestError("A family member cannot be related to themselves.", 400);
    }
    if (relativeProfile.account_status !== "active") {
      throw new RequestError("The matching family profile is disabled.", 409);
    }
    if (relativeProfile.family_root_slug
      && relativeProfile.family_root_slug !== ownerProfile.family_root_slug) {
      throw new RequestError("This person is already linked to a different family branch.", 409);
    }

    const { data: existingRelations, error: existingError } = await admin
      .from("family_profile_relations")
      .select("profile_slug,related_slug,related_name,relation_type")
      .or(`profile_slug.eq.${ownerProfile.slug},profile_slug.eq.${relativeProfile.slug}`);
    if (existingError) throw new Error("Could not check for an existing family relationship.");
    const existing = (existingRelations || []).some((relation) =>
      (relation.profile_slug === ownerProfile?.slug
        && relation.relation_type === relationType
        && (relation.related_slug === relativeProfile.slug
          || normalizeName(relation.related_name) === normalizeName(relativeName)))
      || (relation.profile_slug === relativeProfile.slug
        && relation.relation_type === (relationType === "child" ? "parent" : "spouse")
        && (relation.related_slug === ownerProfile?.slug
          || normalizeName(relation.related_name) === normalizeName(ownerName)))
    );
    if (existing) throw new RequestError("This family relationship is already linked.", 409);

    const relationRows = relationType === "child"
      ? [
          {
            profile_slug: ownerProfile.slug,
            related_slug: relativeProfile.slug,
            related_name: relativeProfile.full_name,
            relation_type: "child"
          },
          {
            profile_slug: relativeProfile.slug,
            related_slug: ownerProfile.slug,
            related_name: ownerProfile.full_name,
            relation_type: "parent"
          }
        ]
      : [
          {
            profile_slug: ownerProfile.slug,
            related_slug: relativeProfile.slug,
            related_name: relativeProfile.full_name,
            relation_type: "spouse"
          },
          {
            profile_slug: relativeProfile.slug,
            related_slug: ownerProfile.slug,
            related_name: ownerProfile.full_name,
            relation_type: "spouse"
          }
        ];
    const { error: insertError } = await admin
      .from("family_profile_relations")
      .insert(relationRows);
    if (insertError) {
      if (insertError.code === "23505") {
        throw new RequestError("This family relationship is already linked.", 409);
      }
      throw new Error("Could not save the family relationship.");
    }
    return {
      owner_name: ownerProfile.full_name,
      relative_name: relativeProfile.full_name,
      relation_type: relationType
    };
  } catch (error) {
    if (relativeWasCreated) {
      const { error: cleanupError } = await admin
        .from("family_profiles")
        .delete()
        .eq("slug", relativeCreatedSlug)
        .is("auth_user_id", null);
      if (cleanupError) console.error("Could not clean up an unused family profile:", cleanupError);
    }
    if (ownerCreatedSlug) {
      const { error: cleanupError } = await admin
        .from("family_profiles")
        .delete()
        .eq("slug", ownerCreatedSlug)
        .is("auth_user_id", null);
      if (cleanupError) console.error("Could not clean up an unused family branch profile:", cleanupError);
    }
    throw error;
  }
}

async function resolveRelativeProfile(
  admin: SupabaseClient,
  creator: FamilyProfile,
  relationIdValue: unknown,
  relationProfileSlugValue: unknown
): Promise<{ targetSlug: string; loginUsername: string }> {
  const relationId = typeof relationIdValue === "string" ? relationIdValue : "";
  if (!/^[1-9]\d{0,18}$/.test(relationId)) {
    throw new RequestError("Choose a valid family member.", 400);
  }
  const requestedRelationProfileSlug = typeof relationProfileSlugValue === "string"
    ? relationProfileSlugValue.trim()
    : "";
  const relationProfileSlug = creator.role === "super_admin"
    ? requestedRelationProfileSlug
    : requestedRelationProfileSlug || creator.slug;
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(relationProfileSlug)) {
    throw new RequestError("Choose a valid family profile for this relationship.", 400);
  }

  const { data: relationOwner, error: ownerError } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,family_root_slug")
    .eq("slug", relationProfileSlug)
    .maybeSingle();
  if (ownerError) throw new Error("Could not verify the selected family relationship.");
  if (!relationOwner
    || relationOwner.role !== "member"
    || relationOwner.account_status !== "active") {
    throw new RequestError("This family relationship is no longer available.", 404);
  }
  if (creator.role !== "super_admin") {
    if (!creator.family_root_slug || creator.family_root_slug !== relationOwner.family_root_slug) {
      throw new RequestError("This family relationship is outside your family branch.", 403);
    }
    if (relationOwner.slug !== creator.slug) {
      const { data: directChild, error: childError } = await admin
        .from("family_profile_relations")
        .select("id")
        .eq("profile_slug", creator.slug)
        .eq("related_slug", relationOwner.slug)
        .eq("relation_type", "child")
        .limit(1);
      if (childError) throw new Error("Could not verify the family relationship owner.");
      if (!directChild?.length) {
        throw new RequestError("You can only create an account for your child or grandchild.", 403);
      }
    }
  }

  const { data: relation, error: relationError } = await admin
    .from("family_profile_relations")
    .select("id,related_slug,related_name,relation_type")
    .eq("id", relationId)
    .eq("profile_slug", relationOwner.slug)
    .maybeSingle();
  if (relationError) throw new Error("Could not load the selected family member.");
  if (!relation) throw new RequestError("This family member is no longer linked to your profile.", 404);
  if (creator.role !== "super_admin"
    && relationOwner.slug !== creator.slug
    && relation.relation_type !== "child") {
    throw new RequestError("Only child profiles can be used to create a grandchild account.", 403);
  }
  if (relation.related_slug) {
    return {
      targetSlug: relation.related_slug,
      loginUsername: relationOwner.full_name
    };
  }
  if (normalizeName(relation.related_name) === normalizeName(relationOwner.full_name)) {
    throw new RequestError("You cannot create another account for your own profile.", 400);
  }

  const { data: profiles, error: profilesError } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
    .eq("role", "member")
    .limit(1000);
  if (profilesError) throw new Error("Could not find the relative's profile.");
  const matches = (profiles || []).filter((profile) => normalizeName(profile.full_name) === normalizeName(relation.related_name));
  if (matches.length > 1) {
    throw new RequestError("More than one profile has this name. Ask the Super Admin to link the correct profile.", 409);
  }

  let target = matches[0] as FamilyProfile | undefined;
  if (!target) {
    const baseSlug = profileSlugBase(relation.related_name);
    for (let attempt = 1; attempt <= 1000; attempt += 1) {
      const suffix = attempt === 1 ? "" : `-${attempt}`;
      const candidateSlug = `${baseSlug.slice(0, 80 - suffix.length).replace(/-+$/g, "")}${suffix}`;
      const { data: createdProfile, error: createProfileError } = await admin
        .from("family_profiles")
        .insert({
          slug: candidateSlug,
          full_name: relation.related_name.trim(),
          role: "member"
        })
        .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
        .maybeSingle();
      if (!createProfileError) {
        target = createdProfile as FamilyProfile;
        break;
      }
      if (createProfileError.code !== "23505") {
        throw new Error("Could not create the relative's profile.");
      }

      const { data: slugCollision, error: collisionError } = await admin
        .from("family_profiles")
        .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
        .eq("slug", candidateSlug)
        .maybeSingle();
      if (collisionError) throw new Error("Could not check the relative's profile URL.");
      if (slugCollision && normalizeName(slugCollision.full_name) === normalizeName(relation.related_name)) {
        target = slugCollision as FamilyProfile;
        break;
      }
    }
    if (!target) throw new Error("Could not generate a unique profile URL for this relative.");
  }

  if (target.slug === relationOwner.slug) {
    throw new RequestError("You cannot create another account for your own profile.", 400);
  }
  if (target.family_root_slug
    && target.family_root_slug !== relationOwner.family_root_slug) {
    throw new RequestError("This family member is linked to a different family branch.", 403);
  }

  const { data: linkedRelation, error: linkError } = await admin
    .from("family_profile_relations")
    .update({ related_slug: target.slug })
    .eq("id", relation.id)
    .eq("profile_slug", relationOwner.slug)
    .is("related_slug", null)
    .select("id")
    .maybeSingle();
  if (linkError) throw new Error("Could not link the family member to their profile.");
  if (!linkedRelation) {
    const { data: currentRelation, error: reloadError } = await admin
      .from("family_profile_relations")
      .select("related_slug")
      .eq("id", relation.id)
      .eq("profile_slug", relationOwner.slug)
      .maybeSingle();
    if (reloadError) throw new Error("Could not verify the family member's profile link.");
    if (!currentRelation?.related_slug) {
      throw new RequestError("This family member's profile changed. Please try again.", 409);
    }
    return {
      targetSlug: currentRelation.related_slug,
      loginUsername: relationOwner.full_name
    };
  }

  return {
    targetSlug: target.slug,
    loginUsername: relationOwner.full_name
  };
}

async function logActivity(
  admin: SupabaseClient,
  actorUserId: string,
  actorSlug: string,
  targetSlug: string,
  action: string,
  details: Record<string, unknown> = {}
) {
  const { error } = await admin.from("account_activity").insert({
    actor_auth_user_id: actorUserId,
    actor_profile_slug: actorSlug,
    target_profile_slug: targetSlug,
    action,
    details
  });
  if (error) throw new Error("The account activity could not be recorded.");
}

async function handleCreate(admin: SupabaseClient, user: User, creator: FamilyProfile, body: Record<string, unknown>) {
  const isSuperAdmin = creator.role === "super_admin";
  if (!isSuperAdmin) {
    const { data: creatorInvite, error: creatorInviteError } = await admin
      .from("family_account_invites")
      .select("status,must_change_password")
      .eq("recipient_auth_user_id", user.id)
      .maybeSingle();
    if (creatorInviteError) throw new Error("Could not verify account access.");
    if (creatorInvite && (creatorInvite.status !== "approved" || creatorInvite.must_change_password)) {
      throw new RequestError("Your family account must be approved before you can create another account.", 403);
    }
    if (creator.role !== "member") {
      throw new RequestError("Only a family member or Super Admin can create a relative's account.", 403);
    }
  }
  let targetSlug: string;
  let loginUsername = creator.full_name;
  if (body.relation_id !== undefined) {
    const resolved = await resolveRelativeProfile(admin, creator, body.relation_id, body.relation_profile_slug);
    targetSlug = resolved.targetSlug;
    loginUsername = resolved.loginUsername;
    if (isSuperAdmin) {
      const requestedSlug = typeof body.target_slug === "string" ? body.target_slug.trim() : "";
      if (requestedSlug && requestedSlug !== targetSlug) {
        throw new RequestError("The selected family member changed. Refresh the family tree and try again.", 409);
      }
    }
  } else {
    targetSlug = typeof body.target_slug === "string" ? body.target_slug.trim() : "";
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(targetSlug)) {
      throw new RequestError("Choose a valid family member.", 400);
    }
    if (!isSuperAdmin && !(await hasFamilyRelation(admin, creator.slug, targetSlug))) {
      throw new RequestError("Only a relative linked to your family profile can receive an account.", 403);
    }
  }
  if (targetSlug === creator.slug) {
    throw new RequestError("You cannot create another account for your own profile.", 400);
  }

  const { data: target, error: targetError } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,auth_user_id,family_root_slug")
    .eq("slug", targetSlug)
    .maybeSingle();
  if (targetError) throw new Error("Could not load the selected family profile.");
  if (!target || target.role !== "member" || target.account_status !== "active") {
    throw new RequestError("The selected active family profile was not found.", 404);
  }
  if (!isSuperAdmin && (!creator.family_root_slug || target.family_root_slug !== creator.family_root_slug)) {
    throw new RequestError("You can only create accounts within your family branch.", 403);
  }
  if (target.auth_user_id) {
    throw new RequestError("This family profile already has a login account.", 409);
  }

  const { data: existingInvite, error: inviteLookupError } = await admin
    .from("family_account_invites")
    .select("id")
    .eq("profile_slug", target.slug)
    .maybeSingle();
  if (inviteLookupError) throw new Error("Could not check the selected profile's account status.");
  if (existingInvite) {
    throw new RequestError("An account setup is already in progress for this family profile.", 409);
  }

  const temporaryPassword = createTemporaryPassword();
  const email = `${target.slug}.fanyawan-davi-fam@gmail.com`;
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true
  });
  if (authError || !authData.user) {
    if (authError?.message.toLowerCase().includes("already")) {
      throw new RequestError("A login account already exists for this profile. Contact the Super Admin to link it.", 409);
    }
    throw new Error("Could not create the family login account.");
  }

  let profileLinked = false;
  let inviteCreated = false;
  try {
    const { data: linkedProfile, error: linkError } = await admin
      .from("family_profiles")
      .update({ auth_user_id: authData.user.id })
      .eq("slug", target.slug)
      .is("auth_user_id", null)
      .select("slug")
      .maybeSingle();
    if (linkError) throw new Error("Could not link the new login to its family profile.");
    if (!linkedProfile) throw new RequestError("This family profile already has a login account.", 409);
    profileLinked = true;

    const { error: insertInviteError } = await admin.from("family_account_invites").insert({
      profile_slug: target.slug,
      creator_profile_slug: creator.slug,
      recipient_auth_user_id: authData.user.id
    });
    if (insertInviteError) throw new Error("Could not save the family account approval request.");
    inviteCreated = true;

    await logActivity(admin, user.id, creator.slug, target.slug, "family_account_created");
  } catch (error) {
    const cleanupErrors: string[] = [];
    if (inviteCreated) {
      const { error: cleanupError } = await admin
        .from("family_account_invites")
        .delete()
        .eq("recipient_auth_user_id", authData.user.id);
      if (cleanupError) cleanupErrors.push("invite cleanup failed");
    }
    if (profileLinked) {
      const { error: cleanupError } = await admin
        .from("family_profiles")
        .update({ auth_user_id: null })
        .eq("slug", target.slug)
        .eq("auth_user_id", authData.user.id);
      if (cleanupError) cleanupErrors.push("profile unlink failed");
    }
    const { error: authCleanupError } = await admin.auth.admin.deleteUser(authData.user.id);
    if (authCleanupError) cleanupErrors.push("login cleanup failed");
    if (cleanupErrors.length) {
      console.error("Family account creation rollback was incomplete:", cleanupErrors);
      throw new Error("Account setup needs Super Admin attention. Do not retry until it has been checked.");
    }
    throw error;
  }

  return {
    profile_slug: target.slug,
    profile_name: target.full_name,
    login_username: isSuperAdmin ? target.full_name : loginUsername,
    temporary_password: temporaryPassword
  };
}

async function handlePasswordReset(
  admin: SupabaseClient,
  user: User,
  creator: FamilyProfile,
  body: Record<string, unknown>
) {
  if (creator.role !== "super_admin") {
    throw new RequestError("Only a Super Admin can reset a family member's password.", 403);
  }
  const targetSlug = typeof body.target_slug === "string" ? body.target_slug.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/i.test(targetSlug)) {
    throw new RequestError("Choose a valid family member.", 400);
  }

  const { data: target, error: targetError } = await admin
    .from("family_profiles")
    .select("slug,full_name,role,account_status,auth_user_id")
    .eq("slug", targetSlug)
    .maybeSingle();
  if (targetError) throw new Error("Could not load the selected family profile.");
  if (!target || target.role !== "member") {
    throw new RequestError("The selected family profile was not found.", 404);
  }
  if (target.account_status !== "active") {
    throw new RequestError("Recover this family account before resetting its password.", 409);
  }
  if (!target.auth_user_id) {
    throw new RequestError("This family profile does not have a login account.", 409);
  }

  const { data: invite, error: inviteError } = await admin
    .from("family_account_invites")
    .select("id,recipient_auth_user_id,status,must_change_password,first_login_at,approved_at")
    .eq("profile_slug", target.slug)
    .maybeSingle();
  if (inviteError) throw new Error("Could not verify the family account setup.");
  if (invite && invite.recipient_auth_user_id !== target.auth_user_id) {
    throw new RequestError("The family login link needs Super Admin review before its password can be reset.", 409);
  }

  const temporaryPassword = createTemporaryPassword();
  let inviteId = invite?.id;
  if (invite) {
    const { data: updatedInvite, error: updateError } = await admin
      .from("family_account_invites")
      .update({
        status: "awaiting_first_login",
        must_change_password: true,
        first_login_at: null,
        approved_at: null
      })
      .eq("id", invite.id)
      .eq("recipient_auth_user_id", target.auth_user_id)
      .select("id")
      .maybeSingle();
    if (updateError) throw new Error("Could not prepare the account for a password reset.");
    if (!updatedInvite) throw new RequestError("The family account changed. Refresh and try again.", 409);
  } else {
    const { data: createdInvite, error: createInviteError } = await admin
      .from("family_account_invites")
      .insert({
        profile_slug: target.slug,
        creator_profile_slug: creator.slug,
        recipient_auth_user_id: target.auth_user_id
      })
      .select("id")
      .maybeSingle();
    if (createInviteError) {
      if (createInviteError.code === "23505") {
        throw new RequestError("The family account changed. Refresh and try again.", 409);
      }
      throw new Error("Could not prepare the account for a password reset.");
    }
    if (!createdInvite) throw new Error("Could not prepare the account for a password reset.");
    inviteId = createdInvite.id;
  }

  const { error: passwordError } = await admin.auth.admin.updateUserById(target.auth_user_id, {
    password: temporaryPassword
  });
  if (passwordError) {
    const rollback = invite
      ? await admin
        .from("family_account_invites")
        .update({
          status: invite.status,
          must_change_password: invite.must_change_password,
          first_login_at: invite.first_login_at,
          approved_at: invite.approved_at
        })
        .eq("id", invite.id)
      : await admin
        .from("family_account_invites")
        .delete()
        .eq("id", inviteId);
    if (rollback.error) {
      console.error("Could not restore the family account after a failed password reset:", rollback.error);
      throw new Error("Password reset failed and the account setup needs Super Admin attention.");
    }
    throw new RequestError("Could not reset the family account password.", 400);
  }

  let auditWarning: string | null = null;
  try {
    await logActivity(admin, user.id, creator.slug, target.slug, "family_account_password_reset");
  } catch (error) {
    console.error("Family account password reset succeeded but its audit event could not be recorded:", error);
    auditWarning = "The password was reset, but the audit trail could not record the change.";
  }

  return {
    profile_slug: target.slug,
    profile_name: target.full_name,
    login_username: target.full_name,
    temporary_password: temporaryPassword,
    audit_warning: auditWarning
  };
}

async function handleCompletePasswordSetup(admin: SupabaseClient, user: User, body: Record<string, unknown>) {
  const newPassword = typeof body.new_password === "string" ? body.new_password : "";
  if (newPassword.length < 6 || newPassword.length > 128) {
    throw new RequestError("Choose a password between 6 and 128 characters.", 400);
  }

  const { data: invite, error: inviteError } = await admin
    .from("family_account_invites")
    .select("id,profile_slug,creator_profile_slug,status,must_change_password")
    .eq("recipient_auth_user_id", user.id)
    .maybeSingle();
  if (inviteError) throw new Error("Could not load the family account setup.");
  if (!invite || invite.status !== "awaiting_first_login" || !invite.must_change_password) {
    throw new RequestError("This account does not need an initial password change.", 409);
  }

  const { data: profile, error: profileError } = await admin
    .from("family_profiles")
    .select("slug,role,account_status,family_root_slug")
    .eq("slug", invite.profile_slug)
    .maybeSingle();
  if (profileError) throw new Error("Could not verify the family account type.");
  if (!profile || profile.role !== "member" || profile.account_status !== "active") {
    throw new RequestError("An active family profile is required to finish account setup.", 403);
  }
  const isFamilyRoot = familyRoots.has(profile.slug)
    && profile.family_root_slug === profile.slug;

  const { error: passwordError } = await admin.auth.admin.updateUserById(user.id, { password: newPassword });
  if (passwordError) throw new RequestError(passwordError.message, 400);

  const setupCompletedAt = new Date().toISOString();
  const nextStatus = isFamilyRoot ? "approved" : "awaiting_creator_approval";
  const { data: updatedInvite, error: updateError } = await admin
    .from("family_account_invites")
    .update({
      status: nextStatus,
      must_change_password: false,
      first_login_at: setupCompletedAt,
      approved_at: isFamilyRoot ? setupCompletedAt : null
    })
    .eq("id", invite.id)
    .eq("status", "awaiting_first_login")
    .select("id")
    .maybeSingle();
  if (updateError) throw new Error("Your password changed, but the creator approval request could not be saved.");
  if (!updatedInvite) {
    throw new RequestError("The account setup state changed. Sign in again to check its status.", 409);
  }

  try {
    await logActivity(
      admin,
      user.id,
      invite.profile_slug,
      invite.profile_slug,
      isFamilyRoot ? "family_account_approved" : "family_account_approval_requested",
      isFamilyRoot ? { method: "automatic_family_root_access" } : {}
    );
  } catch (error) {
    const { error: rollbackError } = await admin
      .from("family_account_invites")
      .update({
        status: "awaiting_first_login",
        must_change_password: true,
        first_login_at: null,
        approved_at: null
      })
      .eq("id", invite.id)
      .eq("status", nextStatus);
    if (rollbackError) console.error("Could not restore the password-setup request state:", rollbackError);
    throw error;
  }

  return { status: nextStatus };
}

async function handleApprove(admin: SupabaseClient, user: User, creator: FamilyProfile, body: Record<string, unknown>) {
  const inviteId = typeof body.invite_id === "string" ? body.invite_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) {
    throw new RequestError("Choose a valid family account approval request.", 400);
  }
  if (creator.role !== "member" && creator.role !== "super_admin") {
    throw new RequestError("Only the family member who created this account or a Super Admin can approve it.", 403);
  }

  let inviteQuery = admin
    .from("family_account_invites")
    .select("id,profile_slug,creator_profile_slug,status,must_change_password")
    .eq("id", inviteId);
  if (creator.role !== "super_admin") {
    inviteQuery = inviteQuery.eq("creator_profile_slug", creator.slug);
  }
  const { data: invite, error: inviteError } = await inviteQuery.maybeSingle();
  if (inviteError) throw new Error("Could not load the family account approval request.");
  if (!invite || invite.status !== "awaiting_creator_approval" || invite.must_change_password) {
    throw new RequestError("This account is not waiting for your approval.", 409);
  }
  if (creator.role !== "super_admin"
    && !(await hasFamilyRelation(admin, creator.slug, invite.profile_slug))
    && !(await shareFamilyBranch(admin, creator.slug, invite.profile_slug))) {
    throw new RequestError("The family relationship was removed, so this account cannot be approved.", 403);
  }

  const { data: target, error: targetError } = await admin
    .from("family_profiles")
    .select("account_status")
    .eq("slug", invite.profile_slug)
    .maybeSingle();
  if (targetError) throw new Error("Could not verify the family profile.");
  if (!target || target.account_status !== "active") {
    throw new RequestError("The family profile is not active and cannot be approved.", 409);
  }

  const { data: approvedInvite, error: approveError } = await admin
    .from("family_account_invites")
    .update({ status: "approved", approved_at: new Date().toISOString() })
    .eq("id", invite.id)
    .eq("status", "awaiting_creator_approval")
    .select("id")
    .maybeSingle();
  if (approveError) throw new Error("Could not approve the family account.");
  if (!approvedInvite) throw new RequestError("This account is no longer waiting for approval.", 409);

  try {
    await logActivity(admin, user.id, creator.slug, invite.profile_slug, "family_account_approved");
  } catch (error) {
    const { error: rollbackError } = await admin
      .from("family_account_invites")
      .update({ status: "awaiting_creator_approval", approved_at: null })
      .eq("id", invite.id)
      .eq("status", "approved");
    if (rollbackError) console.error("Could not restore the account approval request:", rollbackError);
    throw error;
  }

  return { status: "approved" };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") return respond(405, { error: "Use POST for family account requests." });

  const authorization = request.headers.get("Authorization");
  if (!authorization) return respond(401, { error: "Sign in to continue." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("A required Supabase Edge Function environment variable is missing.");
    return respond(500, { error: "The family account service is not configured." });
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  try {
    const { data: authData, error: authError } = await callerClient.auth.getUser();
    if (authError || !authData.user) throw new RequestError("Your sign-in session is invalid. Please sign in again.", 401);
    const body = await request.json().catch(() => {
      throw new RequestError("Send a valid account request.", 400);
    }) as Record<string, unknown>;
    const action = body.action;

    if (action === "complete_password_setup") {
      return respond(200, await handleCompletePasswordSetup(admin, authData.user, body));
    }

    const creator = await getFamilyProfile(admin, authData.user.id);
    if (action === "create") {
      return respond(201, await handleCreate(admin, authData.user, creator, body));
    }
    if (action === "reset_password") {
      return respond(200, await handlePasswordReset(admin, authData.user, creator, body));
    }
    if (action === "approve") {
      return respond(200, await handleApprove(admin, authData.user, creator, body));
    }
    if (action === "add_relative") {
      return respond(201, await handleAddRelative(admin, creator, body));
    }
    throw new RequestError("Choose a supported family account action.", 400);
  } catch (error) {
    if (error instanceof RequestError) return respond(error.status, { error: error.message });
    console.error("Family account request failed:", error);
    return respond(500, { error: error instanceof Error ? error.message : "The family account request failed." });
  }
});
