/**
 * @file Server.js
 * @brief Main entry point for API
 */

// server.js
require('dotenv').config({ path: '../.env' });
const express = require('express');

// This is never called why is it here (JPM)
const cors = require('cors');

const path = require('path');
const fetchUserEvents = require('./dbquery');
const db = require('./db');
const bcrypt = require('bcrypt');


// 2. Import route modules
const calendarRouter = require('./routes/view-calendar');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('view cache');

app.use(express.static(
  'public',
  {
    maxAge: '1d',
    etag: true
  }
));

/**
 * Server listening port
 * @type {number|string}
 */
const PORT = process.env.PORT || 5000;

// 3. Attach global middleware
app.use(express.urlencoded({extended: true}));
app.use(express.json());

// 4. Register API route handlers
app.use('/api/calendar', calendarRouter);

let counter = 1

app.get('/login', (req, res) => {
  res.render('login.ejs')
});

app.post('/login', async(req, res) => {
  const { email, password } = req.body;

  try {
    const result = await db.query(
      `SELECT account_id, password_hash
      FROM account
      WHERE LOWER(email) = LOWER($1)`,
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).send('Invalid email or password.');
    }

    const account = result.rows[0];

    const passwordMatches = await bcrypt.compare(
      password,
      account.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).send('Invalid email or password.');
    }
    res.redirect(`/${account.account_id}`);
  }

  catch(err) {
    console.error(err);
    res.status(500).send('Something went wrong logging in.');
  }
})

app.get('/add-event/:account_id', (req, res) => {
	const {account_id} = req.params;
  res.render('add_event.ejs', {account_id});
});

app.post('/add-event', async (req, res) => {
  const {creator_id, date, startTime, endTime, location, title, description, is_public, category} = req.body;

  // Updated(JPM): Bolean transformation for database
  const is_Public = is_public === 'true';

  const start_timestamp = `${date} ${startTime}`;
  const end_timestamp = `${date} ${endTime}`;
  
  try {
		const {rows} = await db.query(
      
      // Updated(JPM)Tells the DB where to put eight values
			`WITH new_event AS 
      (
				INSERT INTO event (creator_id, start_time, end_time, location, title, description, is_public, category)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8)

				RETURNING event_id, creator_id
			)

			INSERT INTO calendar(event_id, owner_id)
			SELECT event_id, creator_id 
			FROM new_event;
			`, 

      // Allows for Is public and category as option (JPM)
			[creator_id, start_timestamp, end_timestamp,  location, title, description || null, is_Public, category || null]
		);
		return res.redirect(`/${creator_id}`);
  } catch (err) {
	  console.error(err);
	  res.status(500).send("Something went wrong with adding your event");
  }
});

app.get('/create-account', (req, res) => {
  res.render('create_account.ejs')
});

app.post('/create-account', async(req, res) => {
  const { firstName, lastName, email, password, confirmPassword } = req.body;

  if (password !== confirmPassword) {
    return res.status(400).send('Passwords do not match.')
  }

  try {
    const existingAccount = await db.query(
      `SELECT account_id FROM account WHERE email = $1`,
      [email]
    );
    if (existingAccount.rows.length > 0) {
      return res.status(400).send('That email is already registered.');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await db.query(
      `INSERT INTO account (first_name, last_name, email, password_hash)
      VALUES ($1, $2, $3, $4)`,
      [firstName, lastName, email, passwordHash]
    );

    return res.redirect('/login');
  }

  catch (err) {
    console.error(err);
    res.status(500).send('Something went wrong creating your account.');
  }
});

/**
 *@brief(JPM) Allow for event dir to pull from DB 
 */
app.get('/public-events/:account_id', async (req, res) => 
  {
    const { category } = req.query;
    const { account_id } = req.params;
    try
      {
        // Pulls from data base table if no category is selected it shows all, hides claimed events. 
        const { rows: events } = await db.query
        ( `Select event_id, title, description, start_time, end_time, location, category 
        FROM event 
        WHERE is_public = TRUE 
          And NOT EXISTS 
          (
            SELECT 1
            FROM calendar
            WHERE calendar.event_id = event.event_id
              AND  calendar.owner_id = $2
          )
          AND ($1::text IS NULL OR category::text = $1)
        ORDER BY start_time`,
        [category || null, account_id]
        );

        res.render('public_event_dir.ejs', {events, account_id})
      }

    // Catch error
    catch (err)
    {
      console.error(err);
      // 500 status code for Internal Server Error
      res.status(500).send('something went wrong loading public events.')
    }

  });


/**
 *@brief (JPM) Claim public events 
 */
app.post('/public-events/:account_id/add', async (req, res) => 
  {
    const { event_id } = req.body;
    const { account_id } = req.params;
    try
      {
        // Pull from server
        await db.query
          (
            `INSERT INTO calendar (owner_id, event_id)
            SELECT $1, event.event_id
            FROM event
            WHERE event.event_id = $2
              AND event.is_public = TRUE
            ON CONFLICT (owner_id, event_id) DO NOTHING`,
            [account_id, event_id]
          );
      
        res.redirect(`/public-events/${account_id}`);
        }
    catch(err)
    {
      console.error(err);
      // 500 status code for Internal Server Error
      res.status(500).send('Something went wrong adding the event to your calendar.')
    }
  });

app.get('/add-event/:account_id', (req, res) => {
	const {account_id} = req.params;
  res.render('add_event.ejs', {account_id});
});

app.post('/add-event', async (req, res) => {
  const {creator_id, date, startTime, endTime, location, title, description} = req.body;
  const start_timestamp = `${date} ${startTime}`;
  const end_timestamp = `${date} ${endTime}`;
  
  try {
		const {rows} = await db.query(
			`WITH new_event AS (
				INSERT INTO event (creator_id, start_time, end_time, location, title, description)
				VALUES ($1, $2, $3, $4, $5, $6)
				RETURNING event_id, creator_id
			)
			INSERT INTO calendar(event_id, owner_id)
			SELECT event_id, creator_id 
			FROM new_event;
			`, 
			[creator_id, start_timestamp, end_timestamp,  location, title, description || null]
		);
		return res.redirect(`/${creator_id}`);
  } catch (err) {
	  console.error(err);
	  res.status(500).send("Something went wrong with adding your event");
  }
});

app.get('/calendar/:account_id', async (req, res) => {
  const {account_id} = req.params
  try {
    const userEvents = await fetchUserEvents(account_id) || []

    console.log(userEvents, account_id)

    res.render('user_events', {userEvents})
  } catch (err) {
    console.error(err)
    res.status(500).send("Something went wrong but I'm not sure what it is.")
  }
});

app.get('/api/events', async (req, res) => {
	const {start, end, account_id} = req.query;
	
	try {
		const events = await db.query(
		  `SELECT event_id as id, title, start_time AS start, 
		  COALESCE(end_time, start_time + INTERVAL '1 hour') AS "end" FROM event
		   WHERE ($1::timestamp IS NULL OR start_time < $1::timestamp)
		    AND ($2::timestamp IS NULL OR COALESCE(end_time, start_time + INTERVAL '1 hour') > $2::timestamp)
			AND event_id IN 
			(SELECT event_id FROM calendar
			WHERE owner_id = $3);`,
			[end || null, start || null, account_id]
		);
		res.json(events.rows);
	}

	catch (err) {
		console.error(err);
		res.status(500).send('Something went wrong making your calendar.');
	}
	
});

app.get('/', (req, res) => {
	res.redirect('/login');
});

app.get('/:account_id', (req, res) => {
	const {account_id} = req.params;
	res.render('home.ejs', {account_id});
});

// Does it work?
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
