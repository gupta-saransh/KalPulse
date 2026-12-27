# Send steps from your iPhone to KalPulse

A web app cannot read Apple Health. Apple's Shortcuts app can, so a small shortcut sends your last 7 days once a day.

**Not tested on an iPhone yet.** Names can differ a little between iOS versions. Step 5 is there to check the numbers.

## 1. Get your address and token

1. In KalPulse, open **Settings > iPhone sync**.
2. Tap **Create a token**, then **Copy token**. It is shown only once. Paste it in Notes for now.
3. Copy the address too.

Each person makes their own token on their own phone.

## 2. Build the shortcut

Open **Shortcuts**, tap **+**, and name it **KalPulse sync**. Add these actions in order.

1. **Repeat**: set it to **7** times. Actions 2 to 7 go inside the repeat.
2. **Calculate**: Repeat Index **- 1**.
3. **Adjust Date**: **Subtract** the Calculation Result in **days** from **Current Date**.
4. **Format Date**: Date Format **Custom**, format `yyyy-MM-dd`, using the Adjusted Date.
5. **Find Health Samples**: Type is **Steps**, and Start Date is **on** the Adjusted Date. If your version has no "on", use "is between" the start and end of that day.
6. **Calculate Statistics**: **Sum** of the Health Samples.
7. **Dictionary**, then **Add to Variable** named `Days`:
   - `date`, Text: the Formatted Date
   - `steps`, Text: the Statistics result
8. After the repeat ends, **Get Contents of URL**: paste the address. Tap the arrow for more:
   - Method: **POST**
   - Headers: `Authorization` with the value `Bearer ` followed by your token. Keep the space.
   - Request Body: **JSON**
     - `time_zone`, Text: `Asia/Kolkata`, or your own zone
     - `days`, Array: the `Days` variable
9. **Show Result**: Contents of URL.

For active calories, repeat actions 5 and 6 with Type **Active Energy**, and add the sum to the dictionary as `active_kcal`.

## 3. Run it once

Tap play and allow access to Health and to your site. You should see `"ok": true` and `"days": 7`.

- `bad_token`: the token is wrong or was replaced. Check the space after `Bearer`.
- `bad_input`: the message in brackets names the field that is wrong.

## 4. Make it daily

1. In Shortcuts, open **Automation** and tap **+**.
2. Choose **Time of Day**, for example 21:30, **Daily**, and **Run Immediately**.
3. Pick **KalPulse sync**. Then remove **Show Result** from the shortcut.

Health can be unreadable while the phone is locked. That is why it sends 7 days each time: the next run fills the gap. Sending a day twice never counts it twice, and an empty value never replaces a real one.

## 5. Compare with the Health app

Check two days against Health. If KalPulse is too high, your iPhone and Apple Watch are both being counted. Add a filter to **Find Health Samples**: **Source** is your Apple Watch.

## Workouts

I could not confirm in Apple's documentation that Shortcuts can read a workout's duration and calories, so **log workouts by hand on Today**.

If your version does offer them, the same request accepts a `workouts` list:

```json
{ "started_at": "2026-01-31T07:00:00+05:30", "type": "Run", "duration_min": 30, "active_kcal": 250 }
```

## Turn it off

**Settings > iPhone sync > Turn sync off**. The token stops working at once.
