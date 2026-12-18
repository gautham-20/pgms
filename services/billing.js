function dueDate(month) {
    const [year, number] = month.split('-').map(Number);
    return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}
function prorate(amount, month, joinedOn) {
    const days = Number(dueDate(month).slice(-2));
    const first = joinedOn && joinedOn.startsWith(month + '-') ? Number(joinedOn.slice(-2)) : 1;
    return Math.round(amount * (days - first + 1) / days * 100) / 100;
}
module.exports = { dueDate, prorate };
