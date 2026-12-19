const categories = [
  "Wi-Fi issue",
  "Water supply issue",
  "Electricity issue",
  "Bathroom / plumbing issue",
  "Cleaning / hygiene issue",
  "Food / dining issue",
  "Pest control issue",
  "Common area maintenance",
  "Laundry / washing machine issue",
  "Security / safety issue",
  "Noise issue",
  "Other",
];

function validateComplaint(body) {
  const { title, description, visibility, category = "Other" } = body || {};
  if (!["public", "private"].includes(visibility))
    return { error: "Choose Public or Private" };
  if (!categories.includes(category))
    return { error: "Choose a valid complaint category" };
  if (typeof title !== "string" || !title.trim() || title.trim().length > 150)
    return { error: "Enter a title (maximum 150 characters)" };
  if (
    typeof description !== "string" ||
    !description.trim() ||
    description.trim().length > 2000
  )
    return { error: "Enter a description (maximum 2000 characters)" };
  return {
    title: title.trim(),
    description: description.trim(),
    visibility,
    category,
  };
}

// Owner must own the particular PG; even public complaints never cross PG boundaries.
function canViewComplaint(user, complaint, ownerId) {
  if (!user || user.status !== "approved") return false;
  if (user.role === "owner") return user.id === ownerId;
  if (user.pg_id !== complaint.pg_id) return false;
  if (user.role === "warden") return true;
  return (
    user.role === "resident" &&
    (complaint.visibility === "public" || complaint.user_id === user.id)
  );
}

module.exports = { categories, validateComplaint, canViewComplaint };
